import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

// Local integration helper only. Use an idle, dedicated client and an isolated
// pg-boss queue. The fixture schema and its receipts never ship in migrations.
// Do not reuse a client whose rollback remains unconfirmed.
async function pollMigratedOutbox({
  client,
  boss,
  queue,
  schema,
  beforeEnqueue,
}) {
  if (!/^t14_[0-9a-f]{32}$/.test(schema)) {
    throw new Error("Expected an isolated outbox fixture schema");
  }

  try {
    const begin = await client.query("BEGIN");
    if (begin.command !== "BEGIN") {
      throw new Error("Outbox publisher transaction did not begin");
    }
    // Do not lock or mutate API-owned rows. The receipt is the exclusive claim.
    // No high-water mark: transactions can commit out of insertion order.
    const claim = await client.query(
      `INSERT INTO ${schema}.migration_handoff_receipt (event_id)
       SELECT source.event_id
       FROM ordelan.outbox_events AS source
       WHERE NOT EXISTS (
         SELECT 1 FROM ${schema}.migration_handoff_receipt AS receipt
         WHERE receipt.event_id = source.event_id
       )
       ORDER BY source.created_at, source.event_id
       LIMIT 1
       ON CONFLICT DO NOTHING
       RETURNING event_id`,
    );

    if (
      claim.command !== "INSERT" ||
      (claim.rowCount !== 0 && claim.rowCount !== 1) ||
      claim.rows.length !== claim.rowCount
    ) {
      throw new Error("Outbox receipt claim was not acknowledged");
    }
    const eventId = claim.rows[0]?.event_id;
    if (claim.rowCount === 1 && !eventId) {
      throw new Error("Outbox receipt claim did not return an event ID");
    }
    if (eventId) {
      await beforeEnqueue?.(eventId);
      const jobId = await boss.send(
        queue,
        { eventId },
        { db: { executeSql: (sql, values) => client.query(sql, values) } },
      );
      if (!jobId) throw new Error("Outbox job was not enqueued");
    }

    const commit = await client.query("COMMIT");
    if (commit.command !== "COMMIT") {
      throw new Error("Outbox publisher transaction did not commit");
    }
    return eventId ?? null;
  } catch (error) {
    try {
      const rollback = await client.query("ROLLBACK");
      if (rollback.command !== "ROLLBACK") {
        throw new Error("Outbox publisher transaction did not roll back", {
          cause: error,
        });
      }
    } catch (rollbackError) {
      throw new AggregateError(
        [error, rollbackError],
        "Outbox publisher transaction and rollback failed",
        { cause: rollbackError },
      );
    }
    throw error;
  }
}

async function waitForReceiptConflict(admin, first, second) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const { rows } = await admin.query(
      "SELECT $2::integer = ANY(pg_blocking_pids($1)) AS blocked",
      [second.processID, first.processID],
    );
    if (rows[0].blocked) return;
    await delay(20);
  }
  assert.fail("The second outbox receipt claim never blocked on the first");
}

export async function assertMigratedOutboxPolling({
  admin,
  setup,
  boss,
  runtime,
  connectRelay,
  relayPassword,
  schema,
}) {
  assert.match(schema, /^t14_[0-9a-f]{32}$/);
  assert.match(relayPassword, /^[0-9a-f]{48}$/);

  const queue = "fixture_migrated_outbox";
  await boss.createQueue(queue);
  await admin.query(`
    CREATE ROLE fixture_outbox_relay LOGIN NOINHERIT PASSWORD '${relayPassword}';
    GRANT CONNECT ON DATABASE ordelan_local TO fixture_outbox_relay;
  `);
  await setup.query(`
    CREATE TABLE ${schema}.migration_handoff_receipt (event_id uuid PRIMARY KEY);
    GRANT USAGE ON SCHEMA ordelan, ${schema} TO fixture_outbox_relay;
    GRANT SELECT (event_id, created_at) ON ordelan.outbox_events TO fixture_outbox_relay;
    GRANT SELECT ON ${schema}.queue TO fixture_outbox_relay;
    GRANT INSERT, SELECT ON ${schema}.job_common, ${schema}.migration_handoff_receipt TO fixture_outbox_relay;
    GRANT EXECUTE ON FUNCTION ${schema}.job_now() TO fixture_outbox_relay;
  `);
  const relay = await connectRelay("fixture_outbox_relay", relayPassword);
  const replay = await connectRelay("fixture_outbox_relay", relayPassword);

  const poll = (client = relay, destination = queue) =>
    pollMigratedOutbox({ client, boss, queue: destination, schema });
  const counts = async () =>
    (
      await setup.query(
        `SELECT
      (SELECT count(*)::int FROM ${schema}.migration_handoff_receipt) AS receipts,
      (SELECT count(*)::int FROM ${schema}.job_common WHERE name = $1) AS jobs`,
        [queue],
      )
    ).rows[0];
  const append = (id, createdAt) =>
    runtime.query(
      `INSERT INTO ordelan.outbox_events (event_id, aggregate_id, sequence, payload, created_at)
     VALUES ($1, $2, 1, $3, $4)`,
      [
        id,
        randomUUID(),
        { type: "fixture.events.created", version: 1, data: {} },
        createdAt,
      ],
    );

  for (const [client, statement] of [
    [runtime, "SELECT event_id FROM ordelan.outbox_events"],
    [runtime, `SELECT * FROM ${schema}.migration_handoff_receipt`],
    [relay, "SELECT payload FROM ordelan.outbox_events"],
    [relay, "UPDATE ordelan.outbox_events SET created_at = now()"],
    [relay, `SELECT * FROM ${schema}.effect`],
  ]) {
    await assert.rejects(client.query(statement), { code: "42501" });
  }

  const recent = "2026-01-02T00:00:00Z";
  await runtime.query("BEGIN");
  try {
    await append(randomUUID(), recent);
    assert.equal(await poll(), null);
  } finally {
    await runtime.query("ROLLBACK");
  }
  assert.equal(await poll(), null);

  const event = randomUUID();
  await append(event, recent);
  const beginError = new Error("Synthetic lost relay BEGIN acknowledgement");
  await assert.rejects(
    pollMigratedOutbox({
      client: {
        async query(statement, values) {
          const result = await relay.query(statement, values);
          if (statement === "BEGIN") throw beginError;
          return result;
        },
      },
      boss,
      queue,
      schema,
      beforeEnqueue: () => assert.fail("Unconfirmed transaction ran the relay"),
    }),
    (error) => error === beginError,
  );
  const { rows: sessions } = await admin.query(
    `SELECT state = 'idle' AND xact_start IS NULL AS idle
       FROM pg_stat_activity WHERE pid = $1`,
    [relay.processID],
  );
  assert.deepEqual(sessions, [{ idle: true }]);
  assert.deepEqual(await counts(), { receipts: 0, jobs: 0 });
  await assert.rejects(
    pollMigratedOutbox({
      client: {
        query(statement, values) {
          // Return a real successful response that did not open a transaction.
          return relay.query(
            statement === "BEGIN" ? "SELECT 1" : statement,
            values,
          );
        },
      },
      boss,
      queue,
      schema,
      beforeEnqueue: () => assert.fail("Unconfirmed transaction ran the relay"),
    }),
    { message: "Outbox publisher transaction did not begin" },
  );
  assert.deepEqual(await counts(), { receipts: 0, jobs: 0 });

  await assert.rejects(
    pollMigratedOutbox({
      client: {
        query(statement, values) {
          // A SELECT may return an event ID without inserting its receipt.
          if (statement.startsWith("INSERT INTO")) {
            return relay.query("SELECT $1::uuid AS event_id", [event]);
          }
          return relay.query(statement, values);
        },
      },
      boss,
      queue,
      schema,
      beforeEnqueue: () => assert.fail("Unclaimed event reached the queue"),
    }),
    { message: "Outbox receipt claim was not acknowledged" },
  );
  assert.deepEqual(await counts(), { receipts: 0, jobs: 0 });

  const publishFailure = new Error("Synthetic pre-enqueue failure");
  try {
    await assert.rejects(
      pollMigratedOutbox({
        client: {
          query(statement, values) {
            // Leave the real transaction open and return an unrelated success.
            return relay.query(
              statement === "ROLLBACK" ? "SELECT 1" : statement,
              values,
            );
          },
        },
        boss,
        queue,
        schema,
        beforeEnqueue(eventId) {
          assert.equal(eventId, event);
          throw publishFailure;
        },
      }),
      (error) => {
        assert.ok(error instanceof AggregateError);
        assert.equal(error.errors[0], publishFailure);
        assert.equal(error.errors[1], error.cause);
        assert.equal(
          error.cause.message,
          "Outbox publisher transaction did not roll back",
        );
        assert.equal(error.cause.cause, publishFailure);
        return true;
      },
    );
  } finally {
    // The harness still owns the underlying client and can issue a real rollback.
    assert.equal((await relay.query("ROLLBACK")).command, "ROLLBACK");
  }
  assert.deepEqual(await counts(), { receipts: 0, jobs: 0 });

  await assert.rejects(
    poll(relay, "fixture_unconfigured"),
    /does not exist|not enqueued/i,
  );
  assert.deepEqual(await counts(), { receipts: 0, jobs: 0 });
  assert.equal(await poll(replay), event);
  assert.equal(await poll(), null);

  const older = randomUUID();
  await append(older, "2026-01-01T00:00:00Z");
  let competingPoll;
  try {
    const claimed = await pollMigratedOutbox({
      client: relay,
      boss,
      queue,
      schema,
      async beforeEnqueue(eventId) {
        assert.equal(eventId, older);
        // Keep the winning receipt uncommitted until PostgreSQL sees the overlap.
        competingPoll = poll(replay);
        void competingPoll.catch(() => {});
        await waitForReceiptConflict(admin, relay, replay);
      },
    });
    assert.equal(claimed, older);
    assert.equal(await competingPoll, null);
  } finally {
    // Drain the contender after the first poll commits or rolls back.
    await Promise.allSettled([competingPoll]);
  }
  assert.deepEqual(await counts(), { receipts: 2, jobs: 2 });
}
