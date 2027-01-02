import { createHash, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { appendOutboxEvent } from "../outbox/append-event.js";
import {
  checkStagingCapacity,
  checkSyntheticPartnerCapacity,
  lockStagingAdmission,
  recordStagingAdmission,
} from "./staging-admission.js";
import { BookingFailure, StagingBookingPort } from "./staging-booking.port.js";
import type {
  BookingInput,
  QuoteInput,
  QuoteView,
  RequestedBookingView,
} from "./staging-booking.port.js";

type VisitRow = {
  id: string;
  version: number;
  service_id: string;
  start_at: Date;
  end_at: Date;
  price_paise: string;
};
type QuoteRow = VisitRow & { expires_at: Date };
type BookingRow = VisitRow & { confirmation_deadline: Date };
type KeyRow = { request_hash: string; booking_id: string | null };
type SyntheticDispatchScope = Readonly<{ guardId: string; partnerId: string }>;

function visit(row: VisitRow) {
  return {
    id: row.id,
    version: row.version,
    serviceId: row.service_id,
    startAt: row.start_at.toISOString(),
    endAt: row.end_at.toISOString(),
    pricePaise: row.price_paise,
    currency: "INR" as const,
  };
}

function requested(row: BookingRow): RequestedBookingView {
  return {
    ...visit(row),
    status: "REQUESTED",
    confirmationDeadline: row.confirmation_deadline.toISOString(),
  };
}

export class PostgresStagingBooking extends StagingBookingPort {
  constructor(
    private readonly pool: Pool,
    private readonly syntheticDispatch?: SyntheticDispatchScope,
  ) {
    super();
  }

  async quote(customerId: string, input: QuoteInput): Promise<QuoteView> {
    const db = await this.connectRuntime();
    try {
      const result = await db.query<QuoteRow>(
        `WITH instant AS MATERIALIZED (SELECT clock_timestamp() AS now)
       INSERT INTO ordelan.staging_quotes
         (id, customer_id, slot_id, service_id, start_at, end_at, price_paise, expires_at)
       SELECT $1, $2, s.id, s.service_id, s.start_at, s.end_at, s.price_paise,
              least(s.confirmation_deadline, instant.now + make_interval(secs => s.quote_ttl_seconds))
       FROM ordelan.staging_visit_slots s CROSS JOIN instant
       WHERE s.id = $3 AND s.service_id = $4 AND s.confirmation_deadline > instant.now
       RETURNING id, version, service_id, start_at, end_at, price_paise, expires_at`,
        [randomUUID(), customerId, input.slotId, input.serviceId],
      );
      const row = result.rows[0];
      if (!row) throw new BookingFailure("SLOT_UNAVAILABLE");
      return { ...visit(row), expiresAt: row.expires_at.toISOString() };
    } finally {
      db.release();
    }
  }

  async read(
    customerId: string,
    bookingId: string,
  ): Promise<RequestedBookingView> {
    const db = await this.connectRuntime();
    try {
      return requested(
        await this.loadOwnedRequestSnapshot(db, customerId, bookingId),
      );
    } finally {
      db.release();
    }
  }

  async request(customerId: string, key: string, input: BookingInput) {
    const hash = createHash("sha256")
      .update(JSON.stringify([input.quoteId, input.quoteVersion]))
      .digest("hex");
    const db = await this.connectRuntime();
    let discard = false;
    try {
      const begin = await db.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      if (begin.command !== "BEGIN")
        throw new BookingFailure("SERVICE_UNAVAILABLE");
      const result = await this.persist(db, customerId, key, hash, input);
      const commit = await db.query("COMMIT");
      if (commit.command !== "COMMIT")
        throw new BookingFailure("SERVICE_UNAVAILABLE");
      return result;
    } catch (error) {
      try {
        const rollback = await db.query("ROLLBACK");
        discard = rollback.command !== "ROLLBACK";
      } catch {
        discard = true;
      }
      throw error;
    } finally {
      db.release(discard);
    }
  }

  private async connectRuntime() {
    const db = await this.pool.connect();
    try {
      const result = await db.query<{ isolated: boolean }>(
        `SELECT current_database() = 'ordelan_local'
           AND session_user = 'ordelan_runtime'
           AND current_user = session_user AS isolated`,
      );
      if (result.rows[0]?.isolated !== true)
        throw new BookingFailure("SERVICE_UNAVAILABLE");
      return db;
    } catch (error) {
      db.release(true);
      throw error;
    }
  }

  private async loadOwnedRequestSnapshot(
    db: PoolClient,
    customer: string,
    id: string,
  ): Promise<BookingRow> {
    const result = await db.query<BookingRow>(
      `SELECT id, version, service_id, start_at, end_at, price_paise, confirmation_deadline
       FROM ordelan.staging_requested_bookings WHERE id = $1 AND customer_id = $2`,
      [id, customer],
    );
    if (!result.rows[0]) throw new BookingFailure("NOT_FOUND");
    return result.rows[0];
  }

  private async persist(
    db: PoolClient,
    customer: string,
    key: string,
    hash: string,
    input: BookingInput,
  ): Promise<RequestedBookingView> {
    const claim = await db.query(
      `INSERT INTO ordelan.staging_booking_request_keys (customer_id, request_key, request_hash)
       VALUES ($1, $2, $3) ON CONFLICT (customer_id, request_key) DO NOTHING`,
      [customer, key, hash],
    );
    if (
      claim.command !== "INSERT" ||
      (claim.rowCount !== 0 && claim.rowCount !== 1)
    )
      throw new BookingFailure("SERVICE_UNAVAILABLE");
    if (claim.rowCount === 0) {
      const existing = await db.query<KeyRow>(
        `SELECT request_hash, booking_id FROM ordelan.staging_booking_request_keys
         WHERE customer_id = $1 AND request_key = $2`,
        [customer, key],
      );
      const saved = existing.rows[0];
      if (!saved?.booking_id) throw new BookingFailure("SERVICE_UNAVAILABLE");
      if (saved.request_hash !== hash)
        throw new BookingFailure("IDEMPOTENCY_CONFLICT");
      // This slice only inserts immutable requested snapshots. Future mutable
      // states must keep replaying this original create projection.
      return requested(
        await this.loadOwnedRequestSnapshot(db, customer, saved.booking_id),
      );
    }

    const candidate = await db.query<{
      guard_id: string;
      confirmation_deadline: Date;
    }>(
      `SELECT s.guard_id, s.confirmation_deadline
       FROM ordelan.staging_quotes q
       JOIN ordelan.staging_visit_slots s ON s.id = q.slot_id
       WHERE q.id = $1 AND q.customer_id = $2`,
      [input.quoteId, customer],
    );
    const slot = candidate.rows[0];
    if (!slot) throw new BookingFailure("NOT_FOUND");

    const dispatch = this.syntheticDispatch;
    if (dispatch && dispatch.guardId !== slot.guard_id)
      throw new BookingFailure("SLOT_UNAVAILABLE");
    const capacity = await lockStagingAdmission(db, slot.guard_id);
    const eligibility = await db.query<{
      now: Date;
      fresh: boolean;
      booked: boolean;
    }>(
      `WITH instant AS MATERIALIZED (SELECT clock_timestamp() AS now)
       SELECT instant.now, (q.expires_at > instant.now AND q.version = $3) AS fresh,
              EXISTS (SELECT 1 FROM ordelan.staging_requested_bookings b WHERE b.quote_id = q.id) AS booked
       FROM ordelan.staging_quotes q CROSS JOIN instant
       WHERE q.id = $1 AND q.customer_id = $2`,
      [input.quoteId, customer, input.quoteVersion],
    );
    const state = eligibility.rows[0];
    if (!state?.fresh || state.booked) throw new BookingFailure("QUOTE_STALE");
    if (slot.confirmation_deadline <= state.now)
      throw new BookingFailure("SLOT_UNAVAILABLE");
    await checkStagingCapacity(db, slot.guard_id, capacity, state.now);
    if (dispatch)
      await checkSyntheticPartnerCapacity(
        db,
        input.quoteId,
        customer,
        dispatch.partnerId,
      );

    const id = randomUUID();
    const output = await db.query<BookingRow>(
      `INSERT INTO ordelan.staging_requested_bookings
         (id, customer_id, quote_id, service_id, start_at, end_at, price_paise, confirmation_deadline)
       SELECT $1, q.customer_id, q.id, q.service_id, q.start_at, q.end_at, q.price_paise, $4
       FROM ordelan.staging_quotes q WHERE q.id = $2 AND q.customer_id = $3
       RETURNING id, version, service_id, start_at, end_at, price_paise, confirmation_deadline`,
      [id, input.quoteId, customer, slot.confirmation_deadline],
    );
    const snapshot = output.rows[0];
    if (
      output.command !== "INSERT" ||
      output.rowCount !== 1 ||
      output.rows.length !== 1 ||
      snapshot?.id !== id
    )
      throw new BookingFailure("SERVICE_UNAVAILABLE");
    await recordStagingAdmission(
      db,
      id,
      slot.guard_id,
      slot.confirmation_deadline,
    );
    const receiptLink = await db.query(
      `UPDATE ordelan.staging_booking_request_keys SET booking_id = $3
       WHERE customer_id = $1 AND request_key = $2 AND booking_id IS NULL`,
      [customer, key, id],
    );
    if (receiptLink.command !== "UPDATE" || receiptLink.rowCount !== 1)
      throw new BookingFailure("SERVICE_UNAVAILABLE");
    await appendOutboxEvent(db, {
      eventId: randomUUID(),
      aggregateId: id,
      sequence: 1n,
      payload: {
        type: "BookingRequested",
        version: 1,
        data: { bookingId: id, version: 1 },
      },
    });
    return requested(snapshot);
  }
}
