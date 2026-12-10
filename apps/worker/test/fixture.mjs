import assert from "node:assert/strict";
import process from "node:process";
import pg from "pg";

export const queue = "synthetic_recovery";
export const consumer = "synthetic_projection";

export function connection(port, user, password) {
  return {
    host: "127.0.0.1",
    port,
    database: "ordelan_local",
    user,
    password,
    ssl: false,
    connectionTimeoutMillis: 15000,
    statement_timeout: 10000,
    query_timeout: 15000,
  };
}

export function workerConnection(port) {
  return connection(
    port,
    "ordelan_worker",
    process.env.ORDELAN_LOCAL_DB_WORKER_PASSWORD,
  );
}

export function bossOptions(config, schema) {
  return {
    ...config,
    schema,
    migrate: false,
    schedule: false,
    supervise: false,
    useListenNotify: false,
    registerInstance: false,
    persistWarnings: false,
    persistQueueStats: false,
    reindex: false,
    monitorIntervalSeconds: 1,
    pollingIntervalSeconds: 0.5,
  };
}

export async function assertWorker(client) {
  const { rows } = await client.query(
    "SELECT session_user AS login, current_user AS role, current_database() AS db",
  );
  assert.deepEqual(rows, [
    { login: "ordelan_worker", role: "ordelan_worker", db: "ordelan_local" },
  ]);
}

export async function applyEffect(config, schema, eventId) {
  const client = new pg.Client(config);
  await client.connect();
  try {
    await assertWorker(client);
    await client.query("BEGIN");
    try {
      const { rowCount } = await client.query(
        `INSERT INTO ${schema}.receipt (consumer, event_id) VALUES ($1, $2)
         ON CONFLICT (consumer, event_id) DO NOTHING`,
        [consumer, eventId],
      );
      // The projection deliberately has no unique key. Only the receipt guards this insert.
      if (rowCount === 1) {
        await client.query(
          `INSERT INTO ${schema}.effect (event_id) VALUES ($1)`,
          [eventId],
        );
      }
      await client.query("COMMIT");
      return rowCount === 1;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  } finally {
    await client.end();
  }
}
