import type { PoolClient } from "pg";
import { BookingFailure } from "./staging-booking.port.js";

export async function lockStagingAdmission(db: PoolClient, guardId: string) {
  const guard = await db.query<{ capacity: number }>(
    `SELECT capacity FROM ordelan.staging_admission_guards
     WHERE id = $1 FOR NO KEY UPDATE`,
    [guardId],
  );
  const capacity = guard.rows[0]?.capacity;
  if (capacity === undefined) throw new BookingFailure("SLOT_UNAVAILABLE");
  return capacity;
}

/** Caller holds the matching scope's lock until this transaction commits. */
export async function checkStagingCapacity(
  db: PoolClient,
  guardId: string,
  capacity: number,
  now: Date,
) {
  const current = await db.query<{ available: boolean }>(
    `SELECT count(*) < $2 AS available
     FROM ordelan.staging_admission_records
     WHERE guard_id = $1 AND deadline > $3`,
    [guardId, capacity, now],
  );
  if (current.rows[0]?.available !== true)
    throw new BookingFailure("ADMISSION_FULL");
}

/** The isolated fixture has one eligible partner and a shared admission guard. */
export async function checkSyntheticPartnerCapacity(
  db: PoolClient,
  quoteId: string,
  customerId: string,
  partnerId: string,
) {
  const current = await db.query<{ available: boolean }>(
    `SELECT NOT EXISTS (
       SELECT 1 FROM ordelan.synthetic_dispatch_reservations r
       WHERE r.partner_id = $3
         AND tstzrange(r.start_at, r.end_at, '[)') && tstzrange(q.start_at, q.end_at, '[)')
     ) AS available
     FROM ordelan.staging_quotes q
     WHERE q.id = $1 AND q.customer_id = $2`,
    [quoteId, customerId, partnerId],
  );
  if (current.rows[0]?.available !== true)
    throw new BookingFailure("SLOT_UNAVAILABLE");
}

export async function recordStagingAdmission(
  db: PoolClient,
  bookingId: string,
  guardId: string,
  deadline: Date,
) {
  const inserted = await db.query(
    `INSERT INTO ordelan.staging_admission_records (booking_id, guard_id, deadline)
     VALUES ($1, $2, $3)`,
    [bookingId, guardId, deadline],
  );
  if (inserted.command !== "INSERT" || inserted.rowCount !== 1)
    throw new BookingFailure("SERVICE_UNAVAILABLE");
}

/** Release an active record while holding its admission guard. */
export async function releaseStagingAdmission(
  db: PoolClient,
  bookingId: string,
  guardId: string,
) {
  const released = await db.query(
    `DELETE FROM ordelan.staging_admission_records
     WHERE booking_id = $1 AND guard_id = $2`,
    [bookingId, guardId],
  );
  if (released.command !== "DELETE" || released.rowCount !== 1)
    throw new BookingFailure("SERVICE_UNAVAILABLE");
}
