import type { Pool } from "pg";
import { DispatchFailure } from "./staging-dispatch.port.js";

export type FounderQueueItem = {
  bookingId: string;
  bookingVersion: number;
  startAt: string;
  endAt: string;
  confirmationDeadline: string;
};

export abstract class FounderQueuePort {
  abstract list(founderId: string): Promise<{ requests: FounderQueueItem[] }>;
}

type Scope = { founderId: string; customerId: string; slotId: string };
type QueueRow = {
  booking_id: string;
  version: number;
  start_at: Date;
  end_at: Date;
  confirmation_deadline: Date;
};

/** A projection for the disposable signed fixture, not an operations queue. */
export class PostgresIsolatedFounderQueue extends FounderQueuePort {
  constructor(
    private readonly pool: Pool,
    private readonly scope: Scope,
  ) {
    super();
  }

  async list(founderId: string) {
    if (founderId !== this.scope.founderId)
      throw new DispatchFailure("FORBIDDEN");

    const client = await this.pool.connect();
    let discard = true;
    try {
      const check = await client.query<{ ok: boolean }>(`
        SELECT current_database() = 'ordelan_local'
           AND session_user = 'ordelan_runtime'
           AND current_user = session_user
           AND to_regclass('ordelan.synthetic_dispatch_offers') IS NOT NULL AS ok
      `);
      if (check.rows[0]?.ok !== true)
        throw new DispatchFailure("SERVICE_UNAVAILABLE");
      discard = false;

      const { rows } = await client.query<QueueRow>(
        `SELECT b.id AS booking_id, b.version, b.start_at, b.end_at,
                b.confirmation_deadline
           FROM ordelan.staging_requested_bookings b
           JOIN ordelan.staging_quotes q
             ON q.id = b.quote_id AND q.customer_id = b.customer_id
           JOIN ordelan.staging_visit_slots s ON s.id = q.slot_id
           JOIN ordelan.staging_admission_records a
             ON a.booking_id = b.id AND a.guard_id = s.guard_id
           WHERE b.customer_id = $1 AND q.slot_id = $2
             AND b.confirmation_deadline > statement_timestamp()
             AND a.deadline > statement_timestamp()
             AND NOT EXISTS (
               SELECT 1 FROM ordelan.synthetic_dispatch_offers o
                WHERE o.booking_id = b.id
             )
           ORDER BY b.confirmation_deadline, b.id
           LIMIT 20`,
        [this.scope.customerId, this.scope.slotId],
      );
      return {
        requests: rows.map((row) => ({
          bookingId: row.booking_id,
          bookingVersion: row.version,
          startAt: row.start_at.toISOString(),
          endAt: row.end_at.toISOString(),
          confirmationDeadline: row.confirmation_deadline.toISOString(),
        })),
      };
    } finally {
      client.release(discard);
    }
  }
}
