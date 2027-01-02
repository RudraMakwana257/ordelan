import assert from "node:assert/strict";
import process from "node:process";
import pg from "pg";
import { consumeOutboxEvent } from "../dist/outbox/consume-once.js";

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
  let applied;
  try {
    await client.connect();
    await assertWorker(client);
    applied = await consumeOutboxEvent(
      client,
      { consumer, eventId },
      async (transaction) => {
        // The projection deliberately has no unique key. Only the receipt guards this insert.
        await transaction.query(
          `INSERT INTO ${schema}.effect (event_id) VALUES ($1)`,
          [eventId],
        );
      },
    );
  } catch (error) {
    try {
      await client.end();
    } catch (closeError) {
      throw new AggregateError(
        [error, closeError],
        "Worker fixture effect and client cleanup failed",
        { cause: closeError },
      );
    }
    throw error;
  }
  await client.end();
  return applied;
}

export async function assertAbortedEffectIsNotAcknowledged({
  client,
  schema,
  eventId,
}) {
  assert.match(schema, /^t14_[0-9a-f]{32}$/);
  const writeEffect = `INSERT INTO ${schema}.effect (event_id) VALUES ($1)`;
  await assert.rejects(
    consumeOutboxEvent(client, { consumer, eventId }, async (transaction) => {
      await transaction.query(writeEffect, [eventId]);
      // Returning normally from the callback cannot make an aborted SQL
      // transaction commit. PostgreSQL sends ROLLBACK as the COMMIT command tag.
      await assert.rejects(transaction.query(writeEffect, [null]), {
        code: "23502",
      });
    }),
    { message: "Outbox consumer transaction did not commit" },
  );
}
