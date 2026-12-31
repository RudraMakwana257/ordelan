import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const queue = "synthetic_outbox_handoff";

// Exercise the queue adapter without installing a production publisher or schema.
export async function assertTransactionalOutboxHandoff({
  setup,
  producer,
  publisher,
  replayPublisher,
  runtime,
  schema,
}) {
  assert.match(schema, /^t14_[0-9a-f]{32}$/);
  await producer.createQueue(queue);
  await setup.query(`
    CREATE TABLE ${schema}.handoff_source (event_id uuid PRIMARY KEY);
    CREATE TABLE ${schema}.handoff_receipt (event_id uuid PRIMARY KEY);
    CREATE TABLE ${schema}.unrelated_private_fixture (note text);
    GRANT USAGE ON SCHEMA ${schema} TO ordelan_runtime;
    GRANT INSERT ON ${schema}.handoff_source TO ordelan_runtime;
    GRANT SELECT ON ${schema}.handoff_source TO ordelan_worker;
    GRANT SELECT, INSERT ON ${schema}.handoff_receipt TO ordelan_worker;
  `);

  await assert.rejects(
    publisher.query(`SELECT * FROM ${schema}.unrelated_private_fixture`),
    { code: "42501" },
  );
  for (const table of ["handoff_source", "handoff_receipt"]) {
    await assert.rejects(runtime.query(`SELECT * FROM ${schema}.${table}`), {
      code: "42501",
    });
  }

  async function counts(eventId) {
    const { rows } = await setup.query(
      `SELECT
         (SELECT count(*)::int FROM ${schema}.handoff_receipt WHERE event_id = $1::uuid) AS receipts,
         (SELECT count(*)::int FROM ${schema}.job_common
           WHERE name = $2 AND data ->> 'eventId' = $1::text) AS jobs`,
      [eventId, queue],
    );
    return rows[0];
  }

  function append(eventId) {
    return runtime.query(
      `INSERT INTO ${schema}.handoff_source (event_id) VALUES ($1)`,
      [eventId],
    );
  }

  async function handoff(client, eventId, rollback = false) {
    async function finish(expected) {
      const result = await client.query(expected);
      if (result.command !== expected) {
        throw new Error(`Outbox handoff did not acknowledge ${expected}`);
      }
    }

    await client.query("BEGIN");
    try {
      const claim = await client.query(
        `INSERT INTO ${schema}.handoff_receipt (event_id)
         SELECT event_id FROM ${schema}.handoff_source WHERE event_id = $1
         ON CONFLICT DO NOTHING RETURNING event_id`,
        [eventId],
      );
      if (!claim.rowCount) {
        await finish("ROLLBACK");
        return false;
      }
      const jobId = await producer.send(
        queue,
        { eventId },
        { db: { executeSql: (sql, values) => client.query(sql, values) } },
      );
      assert.ok(jobId);
      assert.deepEqual(await counts(eventId), { receipts: 0, jobs: 0 });
      await finish(rollback ? "ROLLBACK" : "COMMIT");
      return true;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  }

  const uncommitted = randomUUID();
  await runtime.query("BEGIN");
  try {
    await append(uncommitted);
    assert.equal(await handoff(publisher, uncommitted), false);
  } finally {
    await runtime.query("ROLLBACK");
  }
  assert.equal(await handoff(publisher, uncommitted), false);
  let substituteRollback = true;
  await assert.rejects(
    handoff(
      {
        async query(sql, values) {
          if (sql === "ROLLBACK" && substituteRollback) {
            substituteRollback = false;
            return publisher.query("SELECT 1");
          }
          return publisher.query(sql, values);
        },
      },
      uncommitted,
    ),
    { message: "Outbox handoff did not acknowledge ROLLBACK" },
  );
  assert.deepEqual(await counts(uncommitted), { receipts: 0, jobs: 0 });

  const eventId = randomUUID();
  await append(eventId);
  assert.equal(await handoff(publisher, eventId, true), true);
  assert.deepEqual(await counts(eventId), { receipts: 0, jobs: 0 });
  await assert.rejects(
    handoff(
      {
        async query(sql, values) {
          if (sql === "COMMIT") {
            // PostgreSQL accepts COMMIT on an aborted transaction but rolls it back.
            await assert.rejects(publisher.query("SELECT 1 / 0"), {
              code: "22012",
            });
          }
          return publisher.query(sql, values);
        },
      },
      eventId,
    ),
    { message: "Outbox handoff did not acknowledge COMMIT" },
  );
  assert.deepEqual(await counts(eventId), { receipts: 0, jobs: 0 });
  assert.equal(await handoff(publisher, eventId), true);
  // Replay from a different session after commit, without relying on an in-memory marker.
  assert.equal(await handoff(replayPublisher, eventId), false);
  assert.deepEqual(await counts(eventId), { receipts: 1, jobs: 1 });

  const concurrent = randomUUID();
  await append(concurrent);
  const results = await Promise.all([
    handoff(publisher, concurrent),
    handoff(replayPublisher, concurrent),
  ]);
  assert.deepEqual(results.sort(), [false, true]);
  assert.deepEqual(await counts(concurrent), { receipts: 1, jobs: 1 });
}
