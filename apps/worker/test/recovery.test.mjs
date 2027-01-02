import assert from "node:assert/strict";
import { execFile, fork } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { EventEmitter, on, once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { performance } from "node:perf_hooks";
import process from "node:process";
import { test } from "node:test";
import { setImmediate } from "node:timers";
import { setTimeout as delay } from "node:timers/promises";
import { URL } from "node:url";
import { promisify } from "node:util";
import pg from "pg";
import { getConstructionPlans, PgBoss } from "pg-boss";
import { consumeOutboxEvent } from "../dist/outbox/consume-once.js";
import { assertTransactionalOutboxHandoff } from "./outbox-handoff.mjs";
import { assertMigratedOutboxPolling } from "./poll-migrated-outbox.mjs";
import {
  assertAbortedEffectIsNotAcknowledged,
  assertWorker,
  bossOptions,
  connection,
  consumer,
  queue,
} from "./fixture.mjs";

const exec = promisify(execFile);
const password = () => randomBytes(24).toString("hex");

function startWorker(port, schema, mode, workerPassword) {
  const child = fork(
    new URL("./recovery-worker.mjs", import.meta.url),
    [String(port), schema, mode],
    {
      env: { ORDELAN_LOCAL_DB_WORKER_PASSWORD: workerPassword },
      stdio: ["ignore", "inherit", "inherit", "ipc"],
    },
  );
  return observeWorker(child, mode);
}

function observeWorker(child, mode) {
  const exited = once(child, "exit");
  const unexpectedExit = exited.then(([code, signal]) => {
    throw new Error(`Worker ${mode} exited early (${code ?? signal})`);
  });
  // Observe early failure even while the parent is checking persisted state.
  unexpectedExit.catch(() => {});
  // Keep listening while the ready message is being validated so a queued
  // delivery in the same turn is available to the second read.
  const messages = on(child, "message", { close: ["disconnect", "close"] });
  const ready = waitForMessage();
  const delivery = ready
    .then((message) => {
      assert.equal(message, "ready");
      return waitForMessage();
    })
    .finally(() => messages.return());
  delivery.catch(() => {});
  function waitForMessage() {
    const message = messages.next().then(({ value, done }) => {
      if (done) throw new Error(`Worker ${mode} IPC closed during handshake`);
      return value[0];
    });
    return Promise.race([
      message,
      unexpectedExit,
      delay(90000, undefined, { ref: false }).then(() => {
        throw new Error(`Worker ${mode} IPC timed out`);
      }),
    ]);
  }
  return { child, exited, ready, delivery, unexpectedExit };
}

test("worker IPC retains a delivery sent in the same turn as ready", async () => {
  const child = new EventEmitter();
  const { delivery, exited } = observeWorker(child, "interrupt");
  const expected = { jobId: "synthetic-job", applied: true };
  child.emit("message", "ready");
  child.emit("message", expected);
  child.emit("disconnect");
  // On a listener regression, exit rejects the orphaned delivery promptly.
  setImmediate(() => {
    child.emit("exit", 0, null);
    child.emit("close", 0, null);
  });
  try {
    assert.deepEqual(await delivery, expected);
    assert.equal(child.listenerCount("message"), 0);
  } finally {
    await exited;
  }
});

test("worker IPC removes its message listener after invalid readiness", async () => {
  const child = new EventEmitter();
  const { delivery } = observeWorker(child, "interrupt");
  child.emit("message", "unexpected");
  try {
    await assert.rejects(delivery, { code: "ERR_ASSERTION" });
    assert.equal(child.listenerCount("message"), 0);
  } finally {
    child.emit("exit", 0, null);
    child.emit("close", 0, null);
  }
});

test("worker IPC fails promptly when the child disconnects during the handshake", async (t) => {
  for (const stage of ["ready", "delivery"]) {
    await t.test(stage, async () => {
      const child = new EventEmitter();
      const { ready, delivery, exited } = observeWorker(child, "interrupt");
      if (stage === "delivery") {
        child.emit("message", "ready");
        await ready;
      }
      const result = stage === "ready" ? ready : delivery;
      const closed = assert.rejects(result, /Worker interrupt IPC closed/);
      child.emit("disconnect");
      // End the synthetic process on the next turn so a regression reports
      // early exit instead of waiting for the real IPC timeout.
      setImmediate(() => {
        child.emit("exit", 0, null);
        child.emit("close", 0, null);
      });
      try {
        await closed;
        await assert.rejects(delivery, /Worker interrupt IPC closed/);
        assert.equal(child.listenerCount("message"), 0);
        assert.equal(child.listenerCount("disconnect"), 0);
      } finally {
        await exited;
      }
    });
  }
});

async function availableLocalPort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  await promisify(server.close.bind(server))();
  return port;
}

async function until(read, matches) {
  const deadline = performance.now() + 45000;
  do {
    const state = await read();
    if (matches(state)) return state;
    await delay(100);
  } while (performance.now() < deadline);
  assert.fail("Timed out waiting for persisted job state");
}

async function assertReceiptContention({ setup, first, second, schema }) {
  for (const rollBackFirst of [false, true]) {
    const eventId = randomUUID();
    const receipt = { consumer, eventId };
    const writeEffect = (transaction) =>
      transaction.query(`INSERT INTO ${schema}.effect (event_id) VALUES ($1)`, [
        eventId,
      ]);
    const effectWritten = Promise.withResolvers();
    const finishFirst = Promise.withResolvers();
    const failure = new Error("Synthetic failure while holding the receipt");
    const firstAttempt = consumeOutboxEvent(
      first,
      receipt,
      async (transaction) => {
        await writeEffect(transaction);
        effectWritten.resolve();
        await finishFirst.promise;
        if (rollBackFirst) throw failure;
      },
    );
    let secondAttempt;
    try {
      await Promise.race([
        effectWritten.promise,
        firstAttempt.then(() => assert.fail("First delivery completed early")),
      ]);
      secondAttempt = consumeOutboxEvent(
        second,
        receipt,
        async (transaction) => {
          assert.ok(
            rollBackFirst,
            "A committed receipt must skip the duplicate effect",
          );
          await writeEffect(transaction);
        },
      );
      void secondAttempt.catch(() => {});
      await until(async () => {
        const { rows } = await setup.query(
          "SELECT $1::int = ANY(pg_blocking_pids($2::int)) AS blocked",
          [first.processID, second.processID],
        );
        return rows[0].blocked;
      }, Boolean);
      finishFirst.resolve();
      if (rollBackFirst) {
        await assert.rejects(firstAttempt, (error) => error === failure);
      } else {
        assert.equal(await firstAttempt, true);
      }
      assert.equal(await secondAttempt, rollBackFirst);

      const { rows } = await setup.query(
        `SELECT
           (SELECT count(*)::int FROM ordelan.consumed_events
            WHERE consumer = $1 AND event_id = $2) AS receipts,
           (SELECT count(*)::int FROM ${schema}.effect
            WHERE event_id = $2) AS effects`,
        [consumer, eventId],
      );
      assert.deepEqual(rows, [{ receipts: 1, effects: 1 }]);
    } finally {
      finishFirst.resolve();
      await Promise.allSettled([firstAttempt, secondAttempt]);
    }
  }
}

test(
  "a worker restart redelivers a committed job without repeating its local effect",
  { timeout: 620000 },
  async (t) => {
    const schema = `t14_${randomUUID().replaceAll("-", "")}`;
    const project = `ordelan-${schema.replace("_", "-")}`;
    const workerPassword = password();
    const port = await availableLocalPort();
    const env = {
      ...process.env,
      ORDELAN_LOCAL_DB_HOST_PORT: String(port),
      ORDELAN_LOCAL_DB_ADMIN_PASSWORD: password(),
      ORDELAN_LOCAL_DB_APP_PASSWORD: password(),
      ORDELAN_LOCAL_DB_MIGRATOR_PASSWORD: password(),
      ORDELAN_LOCAL_DB_RUNTIME_PASSWORD: password(),
      ORDELAN_LOCAL_DB_WORKER_PASSWORD: workerPassword,
    };
    const composeArgs = [
      "compose",
      "-f",
      "infrastructure/compose.yml",
      "-f",
      "apps/worker/test/compose.health.yml",
      "-p",
      project,
    ];
    const compose = (...args) =>
      exec("docker", [...composeArgs, ...args], {
        cwd: new URL("../../..", import.meta.url),
        env,
        timeout: 300000,
      });

    const clients = [];
    const workers = [];
    const connect = async (config) => {
      const client = new pg.Client(config);
      clients.push(client);
      await client.connect();
      return client;
    };

    try {
      try {
        await compose(
          "up",
          "-d",
          "--wait",
          "--wait-timeout",
          "240",
          "--pull",
          "never",
        );
      } catch (error) {
        const { stdout } = await compose("logs", "--tail", "30", "db");
        t.diagnostic(stdout);
        throw error;
      }
      const setupConfig = connection(
        port,
        "ordelan_migrator",
        env.ORDELAN_LOCAL_DB_MIGRATOR_PASSWORD,
      );
      const setup = await connect(setupConfig);
      const {
        rows: [identity],
      } = await setup.query(
        "SELECT session_user AS login, current_database() AS db, current_setting('server_version') AS version",
      );
      assert.equal(identity.login, "ordelan_migrator");
      assert.equal(identity.db, "ordelan_local");
      assert.match(identity.version, /^17\./);
      t.diagnostic(
        `PostgreSQL ${identity.version}, Node ${process.version}, project ${project}`,
      );

      const workerConfig = connection(port, "ordelan_worker", workerPassword);
      const worker = await connect(workerConfig);
      await assertWorker(worker);
      const missingSchema = new PgBoss(bossOptions(workerConfig, schema));
      try {
        await assert.rejects(missingSchema.start(), /not installed|version/i);
      } finally {
        await missingSchema.stop();
      }
      const {
        rows: [beforeSetup],
      } = await setup.query("SELECT to_regnamespace($1) AS schema", [schema]);
      assert.equal(beforeSetup.schema, null);

      await setup.query(getConstructionPlans(schema));
      await setup.query(
        await readFile(
          new URL(
            "../../../packages/database/migrations/0002_outbox_events.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      await setup.query(
        await readFile(
          new URL(
            "../../../packages/database/migrations/0003_consumed_events.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      const producer = new PgBoss(bossOptions(setupConfig, schema));
      try {
        await producer.start();
        await producer.createQueue(queue, {
          expireInSeconds: 15,
          retryLimit: 1,
          retryDelay: 0,
        });
        await setup.query(`
        CREATE TABLE ${schema}.effect (event_id uuid NOT NULL);
        REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA ${schema} FROM PUBLIC;
        GRANT USAGE ON SCHEMA ${schema} TO ordelan_worker;
        GRANT EXECUTE ON FUNCTION ${schema}.job_now() TO ordelan_worker;
        GRANT SELECT ON ${schema}.version TO ordelan_worker;
        GRANT UPDATE (monitor_backoff_on) ON ${schema}.version TO ordelan_worker;
        GRANT SELECT, UPDATE ON ${schema}.queue TO ordelan_worker;
        GRANT SELECT, INSERT, UPDATE, DELETE ON ${schema}.job_common TO ordelan_worker;
        -- The expiry statement includes a dead-letter insert through the partitioned parent.
        GRANT INSERT ON ${schema}.job TO ordelan_worker;
        GRANT SELECT, DELETE ON ${schema}.job_dependency TO ordelan_worker;
        -- Supervision prunes the instance registry even when registration is disabled.
        GRANT SELECT, DELETE ON ${schema}.instance TO ordelan_worker;
        GRANT UPDATE (id) ON ${schema}.instance TO ordelan_worker;
        GRANT USAGE ON SCHEMA ordelan TO ordelan_worker;
        GRANT INSERT ON ordelan.consumed_events TO ordelan_worker;
        GRANT INSERT ON ${schema}.effect TO ordelan_worker;
      `);
        const runtime = await connect(
          connection(
            port,
            "ordelan_runtime",
            env.ORDELAN_LOCAL_DB_RUNTIME_PASSWORD,
          ),
        );
        const replayPublisher = await connect(workerConfig);
        await assertWorker(replayPublisher);
        await assertTransactionalOutboxHandoff({
          setup,
          producer,
          publisher: worker,
          replayPublisher,
          runtime,
          schema,
        });
        t.diagnostic(
          "Synthetic outbox handoff: atomic rollback and commit, bounded role permissions and replay without duplicate jobs",
        );

        const admin = await connect(
          connection(
            port,
            "ordelan_bootstrap",
            env.ORDELAN_LOCAL_DB_ADMIN_PASSWORD,
          ),
        );
        await assertMigratedOutboxPolling({
          admin,
          setup,
          boss: producer,
          runtime,
          connectRelay: (role, secret) =>
            connect(connection(port, role, secret)),
          relayPassword: password(),
          schema,
        });
        t.diagnostic(
          "Migrated outbox polling: restricted columns, enqueue rollback, late commit and concurrent replay",
        );

        const eventId = randomUUID();
        const jobId = await producer.send(queue, { eventId });
        assert.ok(jobId);

        for (const [role, secret] of [
          ["ordelan_runtime", env.ORDELAN_LOCAL_DB_RUNTIME_PASSWORD],
          ["ordelan_probe", env.ORDELAN_LOCAL_DB_APP_PASSWORD],
        ]) {
          const client = await connect(connection(port, role, secret));
          for (const sql of [
            `SELECT * FROM ${schema}.job_common`,
            `INSERT INTO ${schema}.effect (event_id) VALUES ($1)`,
          ]) {
            await assert.rejects(
              client.query(sql, sql.includes("$1") ? [eventId] : []),
              { code: "42501" },
            );
          }
          t.diagnostic(`${role}: queue read and effect insert denied (42501)`);
        }

        for (const sql of [
          "CREATE SCHEMA t14_denied",
          `CREATE TABLE ${schema}.denied (id int)`,
          `SELECT ${schema}.create_queue('denied', '{}'::jsonb)`,
          `SELECT * FROM ${schema}.effect`,
          "SELECT * FROM ordelan.consumed_events",
          "DELETE FROM ordelan.consumed_events",
        ]) {
          await assert.rejects(worker.query(sql), { code: "42501" });
        }
        t.diagnostic(
          "ordelan_worker: database and fixture DDL, queue creation, effect read, receipt read and receipt delete denied (42501)",
        );

        const readJob = async () => {
          const { rows } = await setup.query(
            `SELECT state, retry_count, output,
                  clock_timestamp() > started_on + expire_seconds * interval '1 second' AS expired
           FROM ${schema}.job_common WHERE name = $1 AND id = $2`,
            [queue, jobId],
          );
          assert.equal(rows.length, 1);
          return rows[0];
        };
        const assertEffect = async (count) => {
          const { rows } = await setup.query(`
          SELECT (SELECT count(*)::int FROM ordelan.consumed_events) AS receipts,
                 (SELECT count(*)::int FROM ${schema}.effect) AS effects,
                 (SELECT event_id FROM ${schema}.effect LIMIT 1) AS event_id
        `);
          assert.deepEqual(rows, [
            {
              receipts: count,
              effects: count,
              event_id: count ? eventId : null,
            },
          ]);
        };

        const beginError = new Error("Synthetic lost BEGIN acknowledgement");
        await assert.rejects(
          consumeOutboxEvent(
            {
              async query(sql, values) {
                const result = await worker.query(sql, values);
                if (sql === "BEGIN") throw beginError;
                return result;
              },
            },
            { consumer, eventId },
            () => assert.fail("Unconfirmed transaction ran the projection"),
          ),
          (error) => error === beginError,
        );
        await until(
          async () => {
            const { rows } = await admin.query(
              `SELECT state = 'idle' AND xact_start IS NULL AS idle
             FROM pg_stat_activity WHERE pid = $1`,
              [worker.processID],
            );
            return rows[0]?.idle;
          },
          (idle) => idle === true,
        );
        await assertEffect(0);
        t.diagnostic(
          "The worker connection is idle after a simulated acknowledgement loss following a real BEGIN",
        );

        const failedEffect = new Error(
          "Synthetic effect failed after its database write",
        );
        await assert.rejects(
          consumeOutboxEvent(
            worker,
            { consumer, eventId },
            async (transaction) => {
              await transaction.query(
                `INSERT INTO ${schema}.effect (event_id) VALUES ($1)`,
                [eventId],
              );
              throw failedEffect;
            },
          ),
          (error) => error === failedEffect,
        );
        await assertEffect(0);
        t.diagnostic(
          "The failed effect rolled back its canonical receipt and projection",
        );

        await assertAbortedEffectIsNotAcknowledged({
          client: worker,
          schema,
          eventId,
        });
        await assertEffect(0);
        t.diagnostic(
          "A caught SQL error still aborts the transaction; the receipt remains retryable",
        );

        const first = startWorker(port, schema, "interrupt", workerPassword);
        workers.push(first);
        assert.deepEqual(await first.delivery, { jobId, applied: true });
        const active = await readJob();
        assert.equal(active.state, "active");
        assert.equal(active.retry_count, 0);
        assert.equal(active.expired, false);
        await assertEffect(1);
        assert.ok(first.child.kill("SIGKILL"));
        assert.deepEqual(await first.exited, [null, "SIGKILL"]);
        assert.equal((await readJob()).state, "active");
        t.diagnostic(
          `PID ${first.child.pid}: receipt=1, effect=1, job active at SIGKILL`,
        );

        const restartedAt = performance.now();
        const second = startWorker(port, schema, "recover", workerPassword);
        workers.push(second);
        await second.ready;
        t.diagnostic(
          `PID ${second.child.pid}: restarted with the restricted worker login`,
        );
        await Promise.race([
          until(readJob, (job) => job.state === "active" && job.expired),
          second.unexpectedExit,
        ]);
        assert.ok(second.child.connected);
        second.child.send("supervise");
        t.diagnostic(
          "Database clock confirmed the interrupted job's claim had expired",
        );
        assert.deepEqual(await second.delivery, { jobId, applied: false });
        const completed = await Promise.race([
          until(readJob, (job) => job.state === "completed"),
          second.unexpectedExit,
        ]);
        assert.equal(completed.retry_count, 1);
        assert.deepEqual(completed.output, { applied: false });
        await assertEffect(1);
        assert.ok(second.child.kill("SIGTERM"));
        assert.deepEqual(
          await Promise.race([
            second.exited,
            delay(30000, "shutdown timed out", { ref: false }),
          ]),
          [0, null],
        );
        t.diagnostic(
          `PID ${second.child.pid}: completed in ${Math.round(performance.now() - restartedAt)} ms, retry_count=1, receipt=1, effect=1, SIGTERM exit=0`,
        );
        await assertReceiptContention({
          setup,
          first: worker,
          second: replayPublisher,
          schema,
        });
        t.diagnostic(
          "Canonical receipt contention: waiting delivery skipped after commit and applied after rollback, with one receipt and one effect in each case",
        );
      } finally {
        await producer.stop();
      }
    } finally {
      try {
        for (const { child, exited } of workers) {
          if (child.exitCode === null && child.signalCode === null)
            child.kill("SIGKILL");
          await exited;
        }
        for (const client of clients) await client.end();
      } finally {
        await compose("down", "--volumes", "--remove-orphans");
        const { stdout } = await exec("docker", [
          "volume",
          "ls",
          "-q",
          "--filter",
          `label=com.docker.compose.project=${project}`,
        ]);
        assert.equal(stdout.trim(), "");
        t.diagnostic(
          `Removed disposable Compose project ${project} and verified its volume is gone`,
        );
      }
    }
  },
);
