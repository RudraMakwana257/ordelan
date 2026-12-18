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

export async function recordStagingAdmission(
  db: PoolClient,
  bookingId: string,
  guardId: string,
  deadline: Date,
) {
  await db.query(
    `INSERT INTO ordelan.staging_admission_records (booking_id, guard_id, deadline)
     VALUES ($1, $2, $3)`,
    [bookingId, guardId, deadline],
  );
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
  if (released.rowCount !== 1) throw new BookingFailure("SERVICE_UNAVAILABLE");
}
