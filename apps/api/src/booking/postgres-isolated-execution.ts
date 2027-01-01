import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { appendOutboxEvent } from "../outbox/append-event.js";
import { lockStagingAdmission } from "./staging-admission.js";
import type {
  ExecutionClaim,
  ExecutionStore,
  ExecutionTransaction,
} from "./isolated-staging-execution.js";
import { ExecutionFailure } from "./staging-execution.port.js";
import type {
  ExecutionJob,
  ExecutionReceipt,
  ExecutionStatus,
} from "./staging-execution.port.js";

type Scope = Parameters<ExecutionStore["read"]>[1];
type JobRow = {
  booking_id: string;
  guard_id: string;
  version: number;
  status: ExecutionStatus;
  service_id: string;
  start_at: Date;
  end_at: Date;
};
type ReceiptRow = Pick<JobRow, "booking_id" | "version" | "status">;

const selectJob = `
  SELECT b.id AS booking_id, s.guard_id, COALESCE(h.version, b.version + 1) AS version,
         COALESCE(h.status, 'ASSIGNED') AS status, b.service_id, b.start_at, b.end_at
  FROM ordelan.synthetic_dispatch_reservations r
  JOIN ordelan.staging_requested_bookings b ON b.id = r.booking_id
  JOIN ordelan.staging_quotes q ON q.id = b.quote_id AND q.customer_id = b.customer_id
  JOIN ordelan.staging_visit_slots s ON s.id = q.slot_id
  LEFT JOIN LATERAL (
    SELECT version, status FROM ordelan.synthetic_execution_history
    WHERE booking_id = b.id ORDER BY version DESC LIMIT 1
  ) h ON true
  WHERE b.customer_id = $1 AND r.partner_id = $2 AND q.slot_id = $3`;

function missing(): never {
  throw new ExecutionFailure("SERVICE_UNAVAILABLE");
}
function receipt(row: ReceiptRow): ExecutionReceipt {
  return {
    bookingId: row.booking_id,
    version: row.version,
    status: row.status,
  };
}
function job(row: JobRow): ExecutionJob {
  return {
    ...receipt(row),
    serviceId: row.service_id,
    startAt: row.start_at.toISOString(),
    endAt: row.end_at.toISOString(),
  };
}
async function readJob(db: PoolClient, bookingId: string, scope: Scope) {
  const result = await db.query<JobRow>(selectJob + " AND b.id = $4", [
    scope.customerId,
    scope.partnerId,
    scope.slotId,
    bookingId,
  ]);
  return result.rows[0] ?? null;
}
function key(command: ExecutionClaim) {
  return [command.actorId, command.operation, command.key];
}

class PostgresExecutionTransaction implements ExecutionTransaction {
  constructor(private readonly db: PoolClient) {}

  async claim(command: ExecutionClaim) {
    const claimed = await this.db.query(
      `INSERT INTO ordelan.synthetic_execution_commands (actor_id, operation, request_key, request_hash)
       VALUES ($1, $2, $3, $4) ON CONFLICT (actor_id, operation, request_key) DO NOTHING`,
      [...key(command), command.hash],
    );
    if (
      claimed.command !== "INSERT" ||
      (claimed.rowCount !== 0 && claimed.rowCount !== 1)
    )
      missing();
    if (claimed.rowCount === 1) return null;
    const prior = await this.db.query<ReceiptRow & { request_hash: string }>(
      `SELECT c.request_hash, h.booking_id, h.version, h.status
       FROM ordelan.synthetic_execution_commands c
       LEFT JOIN ordelan.synthetic_execution_history h ON h.booking_id = c.booking_id AND h.version = c.version
       WHERE c.actor_id = $1 AND c.operation = $2 AND c.request_key = $3`,
      key(command),
    );
    const row = prior.rows[0] ?? missing();
    if (row.request_hash !== command.hash)
      throw new ExecutionFailure("IDEMPOTENCY_CONFLICT");
    if (!row.booking_id || !row.version || !row.status) missing();
    return receipt(row);
  }

  async lockJob(bookingId: string, scope: Scope) {
    const initial = await readJob(this.db, bookingId, scope);
    if (!initial) return null;
    // The existing isolated dispatch serializes reservation creation against
    // the same slot guard; use it before the authoritative state read.
    await lockStagingAdmission(this.db, initial.guard_id);
    const current = await readJob(this.db, bookingId, scope);
    return current?.guard_id === initial.guard_id ? job(current) : null;
  }

  async append(
    command: ExecutionClaim,
    current: ExecutionJob,
    next: ExecutionStatus,
  ) {
    const nextVersion = current.version + 1;
    const written = await this.db.query<ReceiptRow>(
      `INSERT INTO ordelan.synthetic_execution_history (booking_id, version, status, actor_id, recorded_at)
       VALUES ($1, $2, $3, $4, clock_timestamp()) RETURNING booking_id, version, status`,
      [current.bookingId, nextVersion, next, command.actorId],
    );
    const [row] = written.rows;
    if (
      written.command !== "INSERT" ||
      written.rowCount !== 1 ||
      written.rows.length !== 1 ||
      row?.booking_id !== current.bookingId ||
      row.version !== nextVersion ||
      row.status !== next
    )
      missing();
    await appendOutboxEvent(this.db, {
      eventId: randomUUID(),
      aggregateId: current.bookingId,
      sequence: BigInt(row.version),
      payload: {
        type: "SyntheticBookingExecutionAdvanced",
        version: 1,
        data: {
          bookingId: current.bookingId,
          version: row.version,
          status: next,
        },
      },
    });
    const finished = await this.db.query(
      `UPDATE ordelan.synthetic_execution_commands SET booking_id = $4, version = $5
       WHERE actor_id = $1 AND operation = $2 AND request_key = $3 AND booking_id IS NULL`,
      [...key(command), row.booking_id, row.version],
    );
    if (finished.command !== "UPDATE" || finished.rowCount !== 1) missing();
    return receipt(row);
  }
}

/** Requires the separate disposable execution schema; never a default provider. */
export class PostgresIsolatedExecution implements ExecutionStore {
  constructor(private readonly pool: Pool) {}
  private async connect() {
    const db = await this.pool.connect();
    try {
      const check = await db.query<{
        ok: boolean;
      }>(`SELECT current_database() = 'ordelan_local'
                AND session_user = 'ordelan_runtime' AND current_user = session_user
                AND to_regclass('ordelan.synthetic_execution_history') IS NOT NULL
                AND to_regclass('ordelan.synthetic_execution_commands') IS NOT NULL AS ok`);
      if (check.rows[0]?.ok !== true) missing();
      return db;
    } catch (error) {
      db.release(true);
      throw error;
    }
  }
  async transaction<T>(work: (tx: ExecutionTransaction) => Promise<T>) {
    const db = await this.connect();
    let discard = false;
    try {
      const begin = await db.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      if (begin.command !== "BEGIN") missing();
      const result = await work(new PostgresExecutionTransaction(db));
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
      throw error;
    } finally {
      db.release(discard);
    }
  }
  async read(bookingId: string, scope: Scope) {
    const db = await this.connect();
    try {
      const row = await readJob(db, bookingId, scope);
      return row ? job(row) : null;
    } finally {
      db.release();
    }
  }
  async list(scope: Scope): Promise<[] | [ExecutionJob]> {
    const db = await this.connect();
    try {
      const result = await db.query<JobRow>(selectJob + " LIMIT 2", [
        scope.customerId,
        scope.partnerId,
        scope.slotId,
      ]);
      if (result.rows.length > 1) missing();
      return result.rows[0] ? [job(result.rows[0])] : [];
    } finally {
      db.release();
    }
  }
}
