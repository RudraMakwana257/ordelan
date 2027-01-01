import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { appendOutboxEvent } from "../outbox/append-event.js";
import type {
  Candidate,
  Command,
  DispatchTransaction,
  IsolatedDispatchStore,
  Offer,
} from "./isolated-staging-dispatch.js";
import {
  lockStagingAdmission,
  releaseStagingAdmission,
} from "./staging-admission.js";
import { DispatchFailure } from "./staging-dispatch.port.js";
import type {
  AcceptedOffer,
  CreatedOffer,
  PartnerOffer,
} from "./staging-dispatch.port.js";

type CandidateRow = {
  booking_id: string;
  guard_id: string;
  slot_id: string;
  version: number;
  confirmation_deadline: Date;
  offer_id: string | null;
  partner_id: string | null;
  expires_at: Date | null;
  accepted_at: Date | null;
};
type OfferRow = {
  id: string;
  booking_id: string;
  partner_id: string;
  expires_at: Date;
};
type AcceptedRow = { offer_id: string; booking_id: string; accepted_at: Date };
type Operation = "offer" | "accept";

// Keep assigned bookings visible to conflict checks after their admission is released.
const selectCandidate = `
  SELECT b.id AS booking_id, s.guard_id, q.slot_id, b.version,
         b.confirmation_deadline, o.id AS offer_id, o.partner_id,
         o.expires_at, r.accepted_at
  FROM ordelan.staging_requested_bookings b
  JOIN ordelan.staging_quotes q ON q.id = b.quote_id AND q.customer_id = b.customer_id
  JOIN ordelan.staging_visit_slots s ON s.id = q.slot_id
  LEFT JOIN ordelan.staging_admission_records a ON a.booking_id = b.id AND a.guard_id = s.guard_id
  LEFT JOIN ordelan.synthetic_dispatch_offers o ON o.booking_id = b.id
  LEFT JOIN ordelan.synthetic_dispatch_reservations r ON r.booking_id = b.id
  WHERE b.customer_id = $1 AND q.slot_id = $2
    AND (a.booking_id IS NOT NULL OR r.booking_id IS NOT NULL)
`;

function candidate(row: CandidateRow): Candidate {
  return {
    bookingId: row.booking_id,
    slotId: row.slot_id,
    guardId: row.guard_id,
    version: row.accepted_at === null ? row.version : row.version + 1,
    status: row.accepted_at === null ? "REQUESTED" : "ASSIGNED",
    cutoff: row.confirmation_deadline,
  };
}

function created(row: OfferRow): CreatedOffer {
  return {
    id: row.id,
    bookingId: row.booking_id,
    partnerId: row.partner_id,
    version: 1,
    status: "OPEN",
    expiresAt: row.expires_at.toISOString(),
  };
}

function accepted(row: AcceptedRow): AcceptedOffer {
  return {
    id: row.offer_id,
    bookingId: row.booking_id,
    version: 2,
    status: "ACCEPTED",
    acceptedAt: row.accepted_at.toISOString(),
  };
}

function missing(): never {
  throw new DispatchFailure("SERVICE_UNAVAILABLE");
}

class PostgresDispatchTransaction implements DispatchTransaction {
  constructor(
    private readonly db: PoolClient,
    private readonly customerId: string,
  ) {}

  private async claim(command: Command, operation: Operation) {
    const key = [command.actorId, operation, command.key];
    const insert = await this.db.query(
      `INSERT INTO ordelan.synthetic_dispatch_commands
         (actor_id, operation, request_key, request_hash)
       VALUES ($1, $2, $3, $4) ON CONFLICT (actor_id, operation, request_key) DO NOTHING`,
      [...key, command.hash],
    );
    if (
      insert.command !== "INSERT" ||
      (insert.rowCount !== 0 && insert.rowCount !== 1)
    )
      missing();
    if (insert.rowCount === 1) return null;
    // A subsequent statement at READ COMMITTED observes the winner of a
    // concurrent insert. No request is returned from an unfinished claim.
    const prior = await this.db.query<{
      request_hash: string;
      offer_id: string | null;
    }>(
      `SELECT request_hash, offer_id FROM ordelan.synthetic_dispatch_commands
       WHERE actor_id = $1 AND operation = $2 AND request_key = $3`,
      key,
    );
    const row = prior.rows[0] ?? missing();
    if (row.request_hash !== command.hash)
      throw new DispatchFailure("IDEMPOTENCY_CONFLICT");
    return row.offer_id ?? missing();
  }

  private async finish(
    command: Command,
    operation: Operation,
    offerId: string,
  ) {
    const result = await this.db.query(
      `UPDATE ordelan.synthetic_dispatch_commands SET offer_id = $4
       WHERE actor_id = $1 AND operation = $2 AND request_key = $3 AND offer_id IS NULL`,
      [command.actorId, operation, command.key, offerId],
    );
    if (result.command !== "UPDATE" || result.rowCount !== 1) missing();
  }

  async claimOffer(command: Command) {
    const id = await this.claim(command, "offer");
    if (!id) return null;
    const result = await this.db.query<OfferRow>(
      `SELECT id, booking_id, partner_id, expires_at
       FROM ordelan.synthetic_dispatch_offers WHERE id = $1`,
      [id],
    );
    return created(result.rows[0] ?? missing());
  }

  async claimAccept(command: Command) {
    const id = await this.claim(command, "accept");
    if (!id) return null;
    const result = await this.db.query<AcceptedRow>(
      `SELECT offer_id, booking_id, accepted_at FROM ordelan.synthetic_dispatch_reservations
       WHERE offer_id = $1 AND partner_id = $2`,
      [id, command.actorId],
    );
    return accepted(result.rows[0] ?? missing());
  }

  private async lockCandidate(sql: string, params: readonly string[]) {
    const values = [this.customerId, ...params];
    const statement = selectCandidate + sql;
    const initial = await this.db.query<CandidateRow>(statement, values);
    if (!initial.rows[0]) return null;
    const { guard_id: guardId } = initial.rows[0];
    await lockStagingAdmission(this.db, guardId);
    const current = await this.db.query<CandidateRow>(statement, values);
    const row = current.rows[0];
    return row?.guard_id === guardId ? row : null;
  }

  async lockBooking(bookingId: string, slotId: string) {
    const row = await this.lockCandidate(" AND b.id = $3", [slotId, bookingId]);
    return row ? candidate(row) : null;
  }

  async lockOffer(offerId: string, partnerId: string, slotId: string) {
    const row = await this.lockCandidate(
      " AND o.id = $3 AND o.partner_id = $4",
      [slotId, offerId, partnerId],
    );
    if (!row?.offer_id || !row.partner_id || !row.expires_at) return null;
    return {
      booking: candidate(row),
      offer: {
        id: row.offer_id,
        bookingId: row.booking_id,
        partnerId: row.partner_id,
        version: row.accepted_at === null ? 1 : 2,
        status:
          row.accepted_at === null ? ("OPEN" as const) : ("ACCEPTED" as const),
        expiresAt: row.expires_at,
      },
    };
  }

  async now() {
    const result = await this.db.query<{ now: Date }>(
      "SELECT clock_timestamp() AS now",
    );
    return result.rows[0]?.now ?? missing();
  }

  async createOffer(command: Command, booking: Candidate, partnerId: string) {
    const offerId = randomUUID();
    const result = await this.db.query<OfferRow>(
      `INSERT INTO ordelan.synthetic_dispatch_offers (id, booking_id, partner_id, expires_at)
       VALUES ($1, $2, $3, $4) ON CONFLICT (booking_id) DO NOTHING
       RETURNING id, booking_id, partner_id, expires_at`,
      [offerId, booking.bookingId, partnerId, booking.cutoff],
    );
    if (
      result.command !== "INSERT" ||
      (result.rowCount !== 0 && result.rowCount !== 1) ||
      result.rows.length !== result.rowCount
    )
      missing();
    const row = result.rows[0];
    if (!row) throw new DispatchFailure("BOOKING_CONFLICT");
    if (
      row.id !== offerId ||
      row.booking_id !== booking.bookingId ||
      row.partner_id !== partnerId ||
      row.expires_at.getTime() !== booking.cutoff.getTime()
    )
      missing();
    await this.finish(command, "offer", offerId);
    return created(row);
  }

  async acceptOffer(
    command: Command,
    offer: Offer,
    booking: Candidate,
    now: Date,
  ) {
    const result = await this.db.query<AcceptedRow>(
      `INSERT INTO ordelan.synthetic_dispatch_reservations
         (offer_id, booking_id, partner_id, start_at, end_at, accepted_at)
       SELECT o.id, b.id, o.partner_id, b.start_at, b.end_at, $5
       FROM ordelan.synthetic_dispatch_offers o
       JOIN ordelan.staging_requested_bookings b ON b.id = o.booking_id
       WHERE o.id = $1 AND b.id = $2 AND o.partner_id = $3 AND b.customer_id = $4
         AND $5 < o.expires_at AND $5 < b.confirmation_deadline
       ON CONFLICT (offer_id) DO NOTHING
       RETURNING offer_id, booking_id, accepted_at`,
      [offer.id, booking.bookingId, command.actorId, this.customerId, now],
    );
    if (
      result.command !== "INSERT" ||
      (result.rowCount !== 0 && result.rowCount !== 1) ||
      result.rows.length !== result.rowCount
    )
      missing();
    const row = result.rows[0];
    if (!row) throw new DispatchFailure("OFFER_CONFLICT");
    await releaseStagingAdmission(this.db, booking.bookingId, booking.guardId);
    await appendOutboxEvent(this.db, {
      eventId: randomUUID(),
      aggregateId: booking.bookingId,
      sequence: 2n,
      payload: {
        type: "SyntheticBookingAssigned",
        version: 1,
        data: { bookingId: booking.bookingId, version: 2 },
      },
    });
    await this.finish(command, "accept", row.offer_id);
    return accepted(row);
  }
}

/** No default registration; the fixture owns both the pool and Customer ID. */
export class PostgresIsolatedDispatch implements IsolatedDispatchStore {
  constructor(
    private readonly pool: Pool,
    private readonly customerId: string,
  ) {}

  private async connect() {
    const db = await this.pool.connect();
    try {
      const check = await db.query<{ ok: boolean }>(
        `SELECT current_database() = 'ordelan_local'
                AND session_user = 'ordelan_runtime'
                AND current_user = session_user
                AND to_regclass('ordelan.synthetic_dispatch_commands') IS NOT NULL AS ok`,
      );
      if (check.rows[0]?.ok !== true) missing();
      return db;
    } catch (error) {
      db.release(true);
      throw error;
    }
  }

  async transaction<T>(work: (tx: DispatchTransaction) => Promise<T>) {
    const db = await this.connect();
    let discard = false;
    try {
      const begin = await db.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      if (begin.command !== "BEGIN") missing();
      const result = await work(
        new PostgresDispatchTransaction(db, this.customerId),
      );
      const commit = await db.query("COMMIT");
      if (commit.command !== "COMMIT") missing();
      return result;
    } catch (error) {
      try {
        const rollback = await db.query("ROLLBACK");
        discard = rollback.command !== "ROLLBACK";
      } catch {
        discard = true;
      }
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "23P01" &&
        "constraint" in error &&
        error.constraint === "synthetic_dispatch_exclude_partner_overlap"
      )
        throw new DispatchFailure("PARTNER_UNAVAILABLE");
      throw error;
    } finally {
      db.release(discard);
    }
  }

  async hasCommittedReservation(
    customerId: string,
    bookingId: string,
    slotId: string,
  ) {
    if (customerId !== this.customerId) return false;
    const db = await this.connect();
    try {
      const result = await db.query<{ assigned: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM ordelan.synthetic_dispatch_reservations r
           JOIN ordelan.staging_requested_bookings b ON b.id = r.booking_id
           JOIN ordelan.staging_quotes q ON q.id = b.quote_id AND q.customer_id = b.customer_id
           WHERE b.customer_id = $1 AND b.id = $2 AND q.slot_id = $3
         ) AS assigned`,
        [customerId, bookingId, slotId],
      );
      return result.rows[0]?.assigned === true;
    } finally {
      db.release();
    }
  }

  async listOpen(
    partnerId: string,
    slotId: string,
  ): Promise<[] | [PartnerOffer]> {
    const db = await this.connect();
    try {
      const result = await db.query<
        OfferRow & {
          service_id: string;
          start_at: Date;
          end_at: Date;
        }
      >(
        `SELECT o.id, o.booking_id, o.partner_id, o.expires_at,
                b.service_id, b.start_at, b.end_at
         FROM ordelan.synthetic_dispatch_offers o
         JOIN ordelan.staging_requested_bookings b ON b.id = o.booking_id
         JOIN ordelan.staging_quotes q ON q.id = b.quote_id AND q.customer_id = b.customer_id
         LEFT JOIN ordelan.synthetic_dispatch_reservations r ON r.offer_id = o.id
         WHERE o.partner_id = $1 AND q.slot_id = $2 AND b.customer_id = $3
           AND r.offer_id IS NULL AND o.expires_at > statement_timestamp()
         LIMIT 2`,
        [partnerId, slotId, this.customerId],
      );
      if (result.rows.length > 1) missing();
      const row = result.rows[0];
      if (!row) return [];

      return [
        {
          id: row.id,
          bookingId: row.booking_id,
          version: 1,
          status: "OPEN",
          expiresAt: row.expires_at.toISOString(),
          serviceId: row.service_id,
          startAt: row.start_at.toISOString(),
          endAt: row.end_at.toISOString(),
        },
      ];
    } finally {
      db.release();
    }
  }
}
