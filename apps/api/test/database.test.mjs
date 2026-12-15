import assert from "node:assert/strict";
import { createServer } from "node:net";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import process from "node:process";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { join, resolve } from "node:path";
import { URL } from "node:url";
import { Controller, Get, Module, Req } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { Client } from "pg";
import { AppModule } from "../dist/app.js";
import {
  AuthModule,
  RequireApplicationRole,
} from "../dist/auth/auth.module.js";
import { PostgresAuthState } from "../dist/auth/postgres-auth-state.js";
import { appendOutboxEvent } from "../dist/outbox/append-event.js";
import { assertReadinessReconnect } from "./readiness-reconnect.mjs";
import { startApiProcess } from "./start-api-process.mjs";
import { assertReservationExclusion } from "./reservation-exclusion.mjs";
import { assertServiceZoneGeometry } from "./service-zone-geometry.mjs";
import { assertStagingBooking } from "./staging-booking-integration.mjs";

const healthContract = JSON.parse(
  await readFile(
    resolve(import.meta.dirname, "../../../packages/contracts/openapi.json"),
    "utf8",
  ),
);

const databasePackage = resolve(
  import.meta.dirname,
  "../../../packages/database",
);
const migrations = join(databasePackage, "migrations");
const journalEntries = JSON.parse(
  await readFile(join(migrations, "meta/_journal.json"), "utf8"),
).entries;

async function assertMigrationJournal(db, entries) {
  const expected = await Promise.all(
    entries.map(async ({ tag, when }) => ({
      hash: createHash("sha256")
        .update(await readFile(join(migrations, `${tag}.sql`)))
        .digest("hex"),
      created_at: String(when),
    })),
  );
  const journal = await db.query(
    "SELECT hash, created_at FROM ordelan_meta.migration_journal ORDER BY id",
  );
  assert.deepEqual(journal.rows, expected);
}

async function runBaselineMigration(env, entries) {
  // Use the same runner and dependencies with only the immutable baseline available.
  const folder = await mkdtemp(join(tmpdir(), "ordelan baseline "));
  try {
    await mkdir(join(folder, "src"));
    await mkdir(join(folder, "migrations/meta"), { recursive: true });
    await Promise.all([
      symlink(
        join(databasePackage, "node_modules"),
        join(folder, "node_modules"),
      ),
      copyFile(
        join(databasePackage, "src/migrate.mjs"),
        join(folder, "src/migrate.mjs"),
      ),
      copyFile(
        join(databasePackage, "src/local-url.mjs"),
        join(folder, "src/local-url.mjs"),
      ),
      ...entries.map(({ tag }) =>
        copyFile(
          join(migrations, `${tag}.sql`),
          join(folder, "migrations", `${tag}.sql`),
        ),
      ),
      writeFile(
        join(folder, "migrations/meta/_journal.json"),
        JSON.stringify({
          version: "7",
          dialect: "postgresql",
          entries,
        }),
      ),
    ]);
    runMigration(join(folder, "src/migrate.mjs"), env);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

function runMigration(script, env) {
  const result = spawnSync(process.execPath, [script], {
    encoding: "utf8",
    env,
    timeout: 15000,
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
}

test("local PostgreSQL supports both extensions and the API is ready", async () => {
  const db = new Client({ connectionTimeoutMillis: 1000 });
  await db.connect();

  try {
    const version = await db.query("SHOW server_version_num");
    assert.match(version.rows[0].server_version_num, /^17[0-9]{4}$/);
    const extensions = await db.query(
      "SELECT extname, extversion FROM pg_extension WHERE extname IN ('btree_gist', 'postgis') ORDER BY extname",
    );
    assert.deepEqual(
      extensions.rows.map(({ extname }) => extname),
      ["btree_gist", "postgis"],
    );
    for (const extension of extensions.rows)
      assert.match(extension.extversion, /^\d/);
    await assertServiceZoneGeometry(db);
    process.stdout.write(
      `PostgreSQL ${Number(version.rows[0].server_version_num) / 10000}; extensions ${extensions.rows.map(({ extname, extversion }) => `${extname}=${extversion}`).join(", ")}\n`,
    );
  } finally {
    await db.end();
  }

  const ready = await requestReadiness();
  assert.equal(ready.statusCode, 200);
  assert.deepEqual(ready.json(), { status: "ok" });
  const readySchema =
    healthContract.paths["/health/ready"].get.responses["200"].content[
      "application/json"
    ].schema;
  assert.deepEqual(
    Object.keys(ready.json()).sort(),
    [...readySchema.required].sort(),
  );
  assert.equal(ready.json().status, readySchema.properties.status.enum[0]);
});

test(
  "readiness recovers in the same API process after losing its database connection",
  { timeout: 20_000 },
  async (t) => {
    await assertReadinessReconnect({
      host: process.env.PGHOST,
      port: Number(process.env.PGPORT),
      async startApi(port) {
        const { url, close } = await startApiProcess(t, {
          PGPORT: String(port),
        });
        return {
          async request(path) {
            const response = await globalThis.fetch(url + path, {
              signal: t.signal,
            });
            const body = await response.json();
            return {
              statusCode: response.status,
              headers: Object.fromEntries(response.headers),
              json: () => body,
            };
          },
          close,
        };
      },
    });
  },
);

test(
  "SIGTERM releases the API's established PostgreSQL readiness connection",
  { timeout: 15_000 },
  async (t) => {
    assert.equal(process.env.PGHOST, "127.0.0.1");
    assert.equal(process.env.PGDATABASE, "ordelan_local");
    assert.equal(process.env.PGUSER, "ordelan_probe");
    const port = Number(process.env.PGPORT);
    assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);

    const observer = new Client({
      connectionTimeoutMillis: 1000,
      statement_timeout: 1000,
    });
    t.after(() => observer.end());
    await observer.connect();
    const applicationName = `probe-shutdown-${randomUUID()}`;
    const readProbeSessions = async () => {
      const { rows } = await observer.query(
        `SELECT pid, state FROM pg_stat_activity
         WHERE datname = current_database() AND usename = current_user
           AND application_name = $1`,
        [applicationName],
      );
      return rows;
    };

    const api = await startApiProcess(t, { PGAPPNAME: applicationName });
    const ready = await globalThis.fetch(`${api.url}/health/ready`, {
      signal: t.signal,
    });
    assert.equal(ready.status, 200);
    assert.deepEqual(await ready.json(), { status: "ok" });
    const sessions = await readProbeSessions();
    assert.equal(sessions.length, 1);
    assert.notEqual(sessions[0].pid, observer.processID);
    assert.equal(sessions[0].state, "idle");

    const shutdown = await api.terminate();
    assert.equal(shutdown.signal, "SIGTERM");
    assert.equal(shutdown.code, null);
    assert.deepEqual(JSON.parse(shutdown.poolClosed), {
      event: "database_probe_pool_closed",
      signal: "SIGTERM",
    });

    // PostgreSQL can remove the backend from its activity view just after
    // the API closes the connection, so wait for that observation.
    let remaining = await readProbeSessions();
    for (let attempt = 0; remaining.length && attempt < 100; attempt += 1) {
      await delay(20, undefined, { signal: t.signal });
      remaining = await readProbeSessions();
    }
    assert.deepEqual(remaining, []);
  },
);

test("local GiST exclusion protects reservations and atomic quote extensions", async () => {
  assert.equal(process.env.PGHOST, "127.0.0.1");
  const port = Number(process.env.PGPORT);
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
  const password = process.env.ORDELAN_LOCAL_DB_MIGRATOR_PASSWORD;
  assert.ok(password, "Set the local Compose migrator password");

  const clients = [];
  try {
    for (let index = 0; index < 3; index += 1) {
      const client = new Client({
        host: "127.0.0.1",
        port,
        database: "ordelan_local",
        user: "ordelan_migrator",
        password,
        connectionTimeoutMillis: 2000,
        statement_timeout: 8000,
      });
      clients.push(client);
      await client.connect();
    }
    const [setup, first, second] = clients;
    await assertReservationExclusion({ setup, first, second });
  } finally {
    await Promise.all(clients.map((client) => client.end()));
  }
});

test("local migration and runtime roles have isolated privileges", async (t) => {
  const adminPassword = process.env.ORDELAN_LOCAL_DB_ADMIN_PASSWORD;
  const runtimeUrl = process.env.DATABASE_URL;
  assert.ok(adminPassword, "Set ORDELAN_LOCAL_DB_ADMIN_PASSWORD");
  assert.ok(runtimeUrl, "Set DATABASE_URL for ordelan_runtime");
  const migratorUrl = process.env.DATABASE_MIGRATION_URL;
  assert.ok(migratorUrl, "Set DATABASE_MIGRATION_URL for ordelan_migrator");
  const probePassword = process.env.ORDELAN_LOCAL_DB_APP_PASSWORD;
  assert.ok(probePassword, "Set ORDELAN_LOCAL_DB_APP_PASSWORD");
  const adminConnection = {
    host: process.env.PGHOST,
    port: Number(process.env.PGPORT ?? 5432),
    database: "ordelan_local",
    user: "ordelan_bootstrap",
    password: adminPassword,
  };
  const admin = new Client(adminConnection);
  const runtime = new Client({ connectionString: runtimeUrl });
  const migrator = new Client({ connectionString: migratorUrl });
  const probe = new Client({
    host: process.env.PGHOST,
    port: Number(process.env.PGPORT ?? 5432),
    database: "ordelan_local",
    user: "ordelan_probe",
    password: probePassword,
  });
  const connected = new Set();
  let fixtureCreated = false;
  try {
    for (const client of [admin, runtime, migrator, probe]) {
      await client.connect();
      connected.add(client);
    }
    const ownership = await admin.query(`
      SELECT n.nspname, pg_get_userbyid(n.nspowner) AS owner
      FROM pg_namespace n WHERE n.nspname IN ('ordelan', 'ordelan_meta') ORDER BY n.nspname
    `);
    assert.deepEqual(ownership.rows, [
      { nspname: "ordelan", owner: "ordelan_migrator" },
      { nspname: "ordelan_meta", owner: "ordelan_migrator" },
    ]);
    const journal = await admin.query(`
      SELECT tableowner FROM pg_tables
      WHERE schemaname = 'ordelan_meta' AND tablename = 'migration_journal'
    `);
    assert.deepEqual(journal.rows, [{ tableowner: "ordelan_migrator" }]);
    await assertMigrationJournal(admin, journalEntries);
    await t.test(
      "identity constraints and object grants apply on a fresh migration",
      (subtest) =>
        checkIdentityTables(subtest, admin, migrator, runtime, probe),
    );

    await t.test(
      "staging-only HTTP booking persists a scoped request, admission and outbox event",
      (subtest) => assertStagingBooking(subtest, migrator, runtimeUrl),
    );

    const identity = await runtime.query(
      "SELECT session_user AS role, current_database() AS database",
    );
    assert.deepEqual(identity.rows, [
      { role: "ordelan_runtime", database: "ordelan_local" },
    ]);
    await assert.rejects(
      runtime.query("CREATE TEMP TABLE runtime_temp_forbidden (id integer)"),
      { code: "42501" },
    );
    await migrator.query(
      "CREATE TABLE ordelan.t02_grant_fixture (id text PRIMARY KEY, label text NOT NULL)",
    );
    fixtureCreated = true;
    await migrator.query(
      "GRANT SELECT, INSERT ON TABLE ordelan.t02_grant_fixture TO ordelan_runtime",
    );
    await migrator.query(
      "INSERT INTO ordelan.t02_grant_fixture VALUES ('gbm-t02-grant-fixture', 'synthetic')",
    );
    await t.test(
      "outbox appends atomically and enforces event uniqueness",
      () => checkOutbox(admin, migrator, runtime, probe, runtimeUrl),
    );
    await t.test(
      "shared admission serializes claims, releases, and pauses and checks expiry after locking",
      () => checkSharedAdmission(admin, migrator, runtime, runtimeUrl),
    );
    await t.test(
      "a dispatch lease takeover fences a waiting stale offer write",
      () => checkDispatchLeaseFence(admin, migrator, runtime, runtimeUrl),
    );
    await t.test(
      "different bookings share one partner's exclusive offer capacity across slots",
      () => checkPartnerOfferCapacity(admin, migrator, runtime, runtimeUrl),
    );
    await t.test(
      "offer acceptance and pending cancellation serialize without orphaned reservations",
      () => checkOfferCancellationRace(admin, migrator, runtime, runtimeUrl),
    );
    await t.test(
      "rescheduling a pending booking fences acceptance of the previous offer",
      () => checkRescheduleOfferRace(admin, migrator, runtime, runtimeUrl),
    );
    await t.test(
      "request retries replay a committed result and can recover a rolled-back claim",
      () => checkRequestIdempotency(admin, migrator, runtime, runtimeUrl),
    );
    await t.test(
      "consumer receipt and local projection commit together under duplicate delivery",
      () =>
        checkConsumerDeduplication(
          admin,
          migrator,
          runtime,
          probe,
          adminConnection,
        ),
    );
    const allowed = await runtime.query(
      "SELECT label FROM ordelan.t02_grant_fixture WHERE id = $1",
      ["gbm-t02-grant-fixture"],
    );
    assert.deepEqual(allowed.rows, [{ label: "synthetic" }]);
    await runtime.query(
      "INSERT INTO ordelan.t02_grant_fixture VALUES ('runtime-write', 'allowed DML')",
    );
    await assert.rejects(
      probe.query("SELECT * FROM ordelan.t02_grant_fixture"),
      { code: "42501" },
    );
    await assert.rejects(
      runtime.query("CREATE TABLE ordelan.runtime_forbidden (id integer)"),
      { code: "42501" },
    );
    await assert.rejects(
      runtime.query(
        "UPDATE ordelan_meta.migration_journal SET created_at = created_at",
      ),
      { code: "42501" },
    );
    await assert.rejects(
      runtime.query("SELECT * FROM ordelan_meta.migration_journal"),
      { code: "42501" },
    );
    await assert.rejects(
      runtime.query("CREATE TABLE public.runtime_forbidden (id integer)"),
      { code: "42501" },
    );

    const acl = await admin.query(`
      SELECT has_schema_privilege('ordelan_runtime', 'ordelan', 'USAGE') AS runtime_usage,
             has_schema_privilege('ordelan_runtime', 'ordelan_meta', 'USAGE') AS runtime_meta_usage,
             has_database_privilege('ordelan_runtime', current_database(), 'TEMP') AS runtime_temp,
             COALESCE((SELECT bool_or(grantee = 0 AND privilege_type = 'USAGE')
                       FROM aclexplode(n.nspacl)), false) AS public_usage
      FROM pg_namespace n WHERE n.nspname = 'ordelan'
    `);
    assert.deepEqual(acl.rows, [
      {
        runtime_usage: true,
        runtime_meta_usage: false,
        runtime_temp: false,
        public_usage: false,
      },
    ]);
  } finally {
    try {
      if (fixtureCreated && connected.has(migrator)) {
        await migrator.query("DROP TABLE IF EXISTS ordelan.t02_grant_fixture");
      }
    } finally {
      await Promise.all([...connected].map((client) => client.end()));
    }
  }
});

async function checkOutbox(admin, migrator, runtime, probe, runtimeUrl) {
  const aggregate = randomUUID();
  const otherAggregate = randomUUID();
  const eventId = randomUUID();
  const rolledBackId = randomUUID();
  const envelope = { type: "fixture.changed", version: 1, data: {} };
  const append = (client, id, aggregateId, sequence, payload = envelope) =>
    appendOutboxEvent(client, { eventId: id, aggregateId, sequence, payload });
  const state = () =>
    migrator.query(
      "SELECT label FROM ordelan.t02_grant_fixture WHERE id = $1",
      [aggregate],
    );
  const events = () =>
    migrator.query(
      "SELECT event_id, sequence FROM ordelan.outbox_events WHERE aggregate_id = $1 ORDER BY sequence",
      [aggregate],
    );
  const committed = [{ event_id: eventId, sequence: "1" }];
  const ownerAndGrants = await admin.query(`
    SELECT c.relowner::regrole::text AS owner,
           ARRAY(SELECT privilege_type FROM aclexplode(c.relacl)
                 WHERE grantee = 'ordelan_runtime'::regrole ORDER BY privilege_type) AS runtime_grants,
           EXISTS(SELECT 1 FROM aclexplode(c.relacl)
                  WHERE grantee IN (0, 'ordelan_probe'::regrole)) AS forbidden_grant
    FROM pg_class c WHERE c.oid = 'ordelan.outbox_events'::regclass
  `);
  assert.deepEqual(ownerAndGrants.rows, [
    {
      owner: "ordelan_migrator",
      runtime_grants: ["INSERT"],
      forbidden_grant: false,
    },
  ]);
  for (const statement of [
    "SELECT * FROM ordelan.outbox_events",
    "UPDATE ordelan.outbox_events SET created_at = now()",
    "DELETE FROM ordelan.outbox_events",
  ]) {
    await assert.rejects(runtime.query(statement), { code: "42501" });
  }
  await assert.rejects(probe.query("SELECT * FROM ordelan.outbox_events"), {
    code: "42501",
  });
  await assert.rejects(append(probe, eventId, aggregate, 1n), {
    code: "42501",
  });
  await migrator.query(
    "GRANT UPDATE ON ordelan.t02_grant_fixture TO ordelan_runtime",
  );
  await migrator.query(
    "INSERT INTO ordelan.t02_grant_fixture VALUES ($1, 'before')",
    [aggregate],
  );

  const contender = new Client({
    connectionString: runtimeUrl,
    connectionTimeoutMillis: 1000,
    statement_timeout: 8000,
  });
  let contention;
  try {
    await runtime.query("BEGIN");
    await runtime.query(
      "UPDATE ordelan.t02_grant_fixture SET label = 'committed' WHERE id = $1",
      [aggregate],
    );
    await append(runtime, eventId, aggregate, 1n);
    assert.deepEqual((await state()).rows, [{ label: "before" }]);
    assert.deepEqual((await events()).rows, []);
    await contender.connect();
    const {
      rows: [{ pid: contenderPid }],
    } = await contender.query("SELECT pg_backend_pid() AS pid");
    contention = assert.rejects(
      append(contender, randomUUID(), aggregate, 1n),
      {
        code: "23505",
        constraint: "outbox_events_aggregate_sequence_key",
      },
    );
    // Handle early rejection while the database lock barrier is being observed.
    void contention.catch(() => {});
    await waitForTransactionBlock(admin, contenderPid, runtime.processID);
    await runtime.query("COMMIT");
    await contention;

    assert.deepEqual((await state()).rows, [{ label: "committed" }]);
    assert.deepEqual((await events()).rows, committed);
    await assert.rejects(append(runtime, eventId, otherAggregate, 1n), {
      code: "23505",
      constraint: "outbox_events_pkey",
    });
    await assert.rejects(append(runtime, eventId, aggregate, 1n), {
      code: "23505",
    });
    assert.deepEqual((await events()).rows, committed);
    const largeSequence = 9_007_199_254_740_993n;
    const otherEventId = randomUUID();
    const otherEnvelope = {
      type: "fixture.changed",
      version: 2,
      data: { changes: ["owner's label"], extra: { applied: true } },
    };
    await append(
      runtime,
      otherEventId,
      otherAggregate,
      largeSequence,
      otherEnvelope,
    );
    const otherEvent = await migrator.query(
      "SELECT event_id, sequence, payload FROM ordelan.outbox_events WHERE aggregate_id = $1",
      [otherAggregate],
    );
    assert.deepEqual(otherEvent.rows, [
      {
        event_id: otherEventId,
        sequence: largeSequence.toString(),
        payload: otherEnvelope,
      },
    ]);

    await runtime.query("BEGIN");
    await runtime.query(
      "UPDATE ordelan.t02_grant_fixture SET label = 'rolled back' WHERE id = $1",
      [aggregate],
    );
    await append(runtime, rolledBackId, aggregate, 2n);
    await runtime.query("ROLLBACK");
    assert.deepEqual((await state()).rows, [{ label: "committed" }]);
    assert.deepEqual((await events()).rows, committed);

    await runtime.query("BEGIN");
    await runtime.query(
      "UPDATE ordelan.t02_grant_fixture SET label = 'duplicate event' WHERE id = $1",
      [aggregate],
    );
    await assert.rejects(append(runtime, eventId, aggregate, 2n), {
      code: "23505",
      constraint: "outbox_events_pkey",
    });
    await runtime.query("ROLLBACK");
    assert.deepEqual((await state()).rows, [{ label: "committed" }]);
    assert.deepEqual((await events()).rows, committed);

    // Correcting invalid event inputs can recover the same transaction.
    const correctedEventId = randomUUID();
    await runtime.query("BEGIN");
    await runtime.query(
      "UPDATE ordelan.t02_grant_fixture SET label = $1 WHERE id = $2",
      ["corrected outbox event", aggregate],
    );
    await assert.rejects(append(runtime, correctedEventId, aggregate, 0n), {
      name: "RangeError",
      message: "Outbox sequence must fit a positive PostgreSQL bigint",
    });
    await assert.rejects(
      append(runtime, correctedEventId, aggregate, 2n, {
        ...envelope,
        version: 1.5,
      }),
      {
        name: "RangeError",
        message: "Outbox payload version must be a positive integer",
      },
    );
    await assert.rejects(
      append(runtime, correctedEventId, aggregate, 2n, {
        ...envelope,
        type: "   ",
      }),
      {
        name: "TypeError",
        message: "Outbox payload type must be a nonblank string",
      },
    );
    await assert.rejects(
      append(runtime, correctedEventId, aggregate, 2n, {
        ...envelope,
        data: ["synthetic"],
      }),
      {
        name: "TypeError",
        message: "Outbox payload data must serialize to a JSON object",
      },
    );
    await append(runtime, correctedEventId, aggregate, 2n);
    assert.deepEqual((await state()).rows, [{ label: "committed" }]);
    assert.deepEqual((await events()).rows, committed);
    assert.equal((await runtime.query("COMMIT")).command, "COMMIT");
    assert.deepEqual((await state()).rows, [
      { label: "corrected outbox event" },
    ]);
    const afterCorrection = [
      ...committed,
      { event_id: correctedEventId, sequence: "2" },
    ];
    assert.deepEqual((await events()).rows, afterCorrection);

    // The database still defends other writers that bypass the helper.
    const insertDirectly = (sequence, payload) =>
      runtime.query(
        "INSERT INTO ordelan.outbox_events (event_id, aggregate_id, sequence, payload) VALUES ($1, $2, $3, $4)",
        [randomUUID(), aggregate, sequence, JSON.stringify(payload)],
      );
    await assert.rejects(insertDirectly("0", envelope), {
      code: "23514",
      constraint: "outbox_events_sequence_check",
    });
    assert.deepEqual((await events()).rows, afterCorrection);
    for (const badPayload of [
      [],
      { type: "fixture.changed", data: {} },
      { ...envelope, version: "1" },
      { ...envelope, version: 0 },
      { ...envelope, version: 1.5 },
      { ...envelope, type: " " },
      { ...envelope, data: [] },
    ]) {
      await assert.rejects(insertDirectly("3", badPayload), {
        code: "23514",
        constraint: "outbox_events_payload_envelope",
      });
    }
    assert.deepEqual((await events()).rows, afterCorrection);
  } finally {
    try {
      await runtime.query("ROLLBACK");
      await contention?.catch(() => {});
    } finally {
      await contender.end();
      await migrator.query(
        "DELETE FROM ordelan.outbox_events WHERE aggregate_id IN ($1, $2)",
        [aggregate, otherAggregate],
      );
    }
  }
}

async function checkSharedAdmission(admin, setup, first, runtimeUrl) {
  const schema = `fixture_admission_${randomUUID().replaceAll("-", "")}`;
  const second = new Client({
    connectionString: runtimeUrl,
    connectionTimeoutMillis: 2000,
    statement_timeout: 8000,
  });
  const firstBooking = randomUUID();
  const secondBooking = randomUUID();

  async function lockGuard(client) {
    const guard = await client.query(
      `SELECT capacity, intake_open FROM ${schema}.guard WHERE id = 1 FOR UPDATE`,
    );
    assert.equal(guard.rowCount, 1);
    return guard.rows[0];
  }

  // Synthetic database primitive. The one remaining place is fixture data.
  async function admit(client, booking, zone) {
    const { capacity, intake_open: intakeOpen } = await lockGuard(client);
    if (!intakeOpen) return 0;
    const { rowCount } = await client.query(
      `INSERT INTO ${schema}.pending (booking_id, zone)
       SELECT $1, $2 WHERE (
         SELECT count(*) FROM ${schema}.pending WHERE released_by IS NULL
       ) < $3`,
      [booking, zone, capacity],
    );
    return rowCount;
  }

  async function release(client, booking, reason) {
    await lockGuard(client);
    const { rowCount } = await client.query(
      `UPDATE ${schema}.pending SET released_by = $2
       WHERE booking_id = $1 AND released_by IS NULL
         AND ($2 <> 'accepted' OR confirmation_deadline > clock_timestamp())`,
      [booking, reason],
    );
    return rowCount;
  }

  await setup.query(`CREATE SCHEMA ${schema}`);
  let competingWrite;
  try {
    await setup.query(`
      CREATE TABLE ${schema}.guard (
        id integer PRIMARY KEY, capacity integer NOT NULL, intake_open boolean NOT NULL
      );
      CREATE TABLE ${schema}.pending (
        booking_id uuid PRIMARY KEY, zone text NOT NULL, released_by text,
        confirmation_deadline timestamptz NOT NULL DEFAULT clock_timestamp() + interval '1 hour'
      );
      INSERT INTO ${schema}.guard VALUES (1, 1, true);
      GRANT USAGE ON SCHEMA ${schema} TO ordelan_runtime;
      GRANT SELECT, UPDATE (id) ON ${schema}.guard TO ordelan_runtime;
      GRANT SELECT, INSERT ON ${schema}.pending TO ordelan_runtime;
      GRANT UPDATE (released_by) ON ${schema}.pending TO ordelan_runtime;
    `);
    await second.connect();
    await first.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    assert.equal(await admit(first, firstBooking, "synthetic-zone-a"), 1);

    await second.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    competingWrite = admit(second, secondBooking, "synthetic-zone-b");
    void competingWrite.catch(() => {});
    await waitForTransactionBlock(admin, second.processID, first.processID);
    assert.equal((await first.query("COMMIT")).command, "COMMIT");
    assert.equal(await competingWrite, 0);
    assert.equal((await second.query("COMMIT")).command, "COMMIT");

    const { rows } = await setup.query(
      `SELECT booking_id, zone FROM ${schema}.pending`,
    );
    assert.deepEqual(rows, [
      { booking_id: firstBooking, zone: "synthetic-zone-a" },
    ]);

    await first.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    assert.equal(await release(first, firstBooking, "cancelled"), 1);
    await second.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    competingWrite = release(second, firstBooking, "expired");
    void competingWrite.catch(() => {});
    await waitForTransactionBlock(admin, second.processID, first.processID);
    assert.equal((await first.query("COMMIT")).command, "COMMIT");
    assert.equal(await competingWrite, 0);
    assert.equal(await admit(second, secondBooking, "synthetic-zone-b"), 1);
    assert.equal((await second.query("COMMIT")).command, "COMMIT");

    const persisted = await setup.query(
      `SELECT booking_id, zone, released_by FROM ${schema}.pending
       ORDER BY released_by NULLS LAST`,
    );
    assert.deepEqual(persisted.rows, [
      {
        booking_id: firstBooking,
        zone: "synthetic-zone-a",
        released_by: "cancelled",
      },
      {
        booking_id: secondBooking,
        zone: "synthetic-zone-b",
        released_by: null,
      },
    ]);

    // Give the fixture space so capacity alone cannot explain a denial.
    await setup.query(`UPDATE ${schema}.guard SET capacity = 2 WHERE id = 1`);
    const thirdBooking = randomUUID();
    await setup.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    let pauseCommitted = false;
    try {
      await setup.query(
        `UPDATE ${schema}.guard SET intake_open = false WHERE id = 1`,
      );
      await second.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      competingWrite = admit(second, thirdBooking, "synthetic-zone-a");
      void competingWrite.catch(() => {});
      await waitForTransactionBlock(admin, second.processID, setup.processID);
      assert.equal((await setup.query("COMMIT")).command, "COMMIT");
      pauseCommitted = true;
      assert.equal(await competingWrite, 0);
      assert.equal((await second.query("COMMIT")).command, "COMMIT");
    } finally {
      if (!pauseCommitted) await setup.query("ROLLBACK");
    }

    const afterPause = await setup.query(
      `SELECT booking_id, zone, released_by FROM ${schema}.pending
       ORDER BY released_by NULLS LAST`,
    );
    assert.deepEqual(afterPause.rows, persisted.rows);

    await setup.query(
      `UPDATE ${schema}.guard SET intake_open = true WHERE id = 1`,
    );
    await second.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    assert.equal(await admit(second, thirdBooking, "synthetic-zone-a"), 1);
    assert.equal((await second.query("COMMIT")).command, "COMMIT");

    await first.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    await lockGuard(first);
    await second.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    competingWrite = release(second, secondBooking, "accepted");
    void competingWrite.catch(() => {});
    await waitForTransactionBlock(admin, second.processID, first.processID);
    const {
      rows: [waiting],
    } = await setup.query(
      `SELECT confirmation_deadline > clock_timestamp() AS still_open
       FROM ${schema}.pending WHERE booking_id = $1`,
      [secondBooking],
    );
    assert.equal(waiting.still_open, true);
    // Arm the fixture deadline only after observing the blocked acceptance.
    const deadline = await setup.query(
      `WITH armed AS (
         UPDATE ${schema}.pending
         SET confirmation_deadline = clock_timestamp() + interval '100 milliseconds'
         WHERE booking_id = $1
         RETURNING confirmation_deadline
       )
       SELECT pg_sleep_until(confirmation_deadline) FROM armed`,
      [secondBooking],
    );
    assert.equal(deadline.rowCount, 1);
    assert.equal((await first.query("COMMIT")).command, "COMMIT");
    assert.equal(await competingWrite, 0);

    const {
      rows: [expired],
    } = await second.query(
      `SELECT released_by, transaction_timestamp() < confirmation_deadline AS was_open,
            clock_timestamp() >= confirmation_deadline AS is_expired
       FROM ${schema}.pending WHERE booking_id = $1`,
      [secondBooking],
    );
    assert.deepEqual(expired, {
      released_by: null,
      was_open: true,
      is_expired: true,
    });
    assert.equal(await release(second, thirdBooking, "accepted"), 1);
    assert.equal((await second.query("COMMIT")).command, "COMMIT");
  } finally {
    try {
      await first.query("ROLLBACK");
    } finally {
      try {
        await Promise.allSettled([competingWrite]);
        await second.end();
      } finally {
        await setup.query(
          `DROP TABLE IF EXISTS ${schema}.pending, ${schema}.guard; DROP SCHEMA ${schema}`,
        );
      }
    }
  }
}

async function waitForTransactionBlock(admin, contenderPid, writerPid) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const { rows } = await admin.query(
      "SELECT $2::integer = ANY(pg_blocking_pids($1)) AS blocked",
      [contenderPid, writerPid],
    );
    if (rows[0].blocked) return;
    await delay(20);
  }
  assert.fail("The competing transaction never blocked on the writer");
}

async function checkDispatchLeaseFence(admin, setup, first, runtimeUrl) {
  const schema = `fixture_dispatch_${randomUUID().replaceAll("-", "")}`;
  const dispatch = `${schema}.dispatch`;
  const booking = randomUUID();
  const second = new Client({
    connectionString: runtimeUrl,
    connectionTimeoutMillis: 2000,
    statement_timeout: 8000,
  });
  const expiredLease = { generation: 1, token: 1, owner: "synthetic-earlier" };
  const nextOwner = "synthetic-replacement";

  // This fixture row stands in for the booking guard and lease state.
  async function openOffer(client, { generation, token, owner }) {
    const guard = await client.query(
      `SELECT id FROM ${dispatch} WHERE id = $1 FOR UPDATE`,
      [booking],
    );
    assert.equal(guard.rowCount, 1);
    const result = await client.query(
      `UPDATE ${dispatch} SET offer_open = true
       WHERE id = $1 AND generation = $2 AND token = $3 AND owner = $4
         AND lease_until > clock_timestamp() AND NOT offer_open`,
      [booking, generation, token, owner],
    );
    return result.rowCount;
  }

  await setup.query(`CREATE SCHEMA ${schema}`);
  let waitingOffer;
  try {
    await setup.query(`
      CREATE TABLE ${dispatch} (
        id uuid PRIMARY KEY, generation integer NOT NULL, token integer NOT NULL,
        owner text NOT NULL, lease_until timestamptz NOT NULL,
        offer_open boolean NOT NULL DEFAULT false
      );
      GRANT USAGE ON SCHEMA ${schema} TO ordelan_runtime;
      GRANT SELECT ON ${dispatch} TO ordelan_runtime;
      GRANT UPDATE (token, owner, lease_until, offer_open)
        ON ${dispatch} TO ordelan_runtime;
    `);
    await setup.query(
      `INSERT INTO ${dispatch} (id, generation, token, owner, lease_until)
       VALUES ($1, $2, $3, $4, clock_timestamp() - interval '1 minute')`,
      [
        booking,
        expiredLease.generation,
        expiredLease.token,
        expiredLease.owner,
      ],
    );
    await second.connect();

    await first.query("BEGIN");
    assert.equal(await openOffer(first, expiredLease), 0);
    const {
      rows: [newLease],
    } = await first.query(
      `UPDATE ${dispatch}
       SET token = token + 1, owner = $2, lease_until = clock_timestamp() + interval '1 hour'
       WHERE id = $1 AND lease_until <= clock_timestamp()
       RETURNING generation, token, owner`,
      [booking, nextOwner],
    );
    assert.deepEqual(newLease, { generation: 1, token: 2, owner: nextOwner });

    await second.query("BEGIN");
    waitingOffer = openOffer(second, expiredLease);
    void waitingOffer.catch(() => {});
    await waitForTransactionBlock(admin, second.processID, first.processID);
    assert.equal((await first.query("COMMIT")).command, "COMMIT");
    assert.equal(await waitingOffer, 0);

    // The live owner still needs both the current generation and token.
    assert.equal(await openOffer(second, { ...newLease, generation: 0 }), 0);
    assert.equal(await openOffer(second, { ...newLease, token: 1 }), 0);
    assert.equal(await openOffer(second, newLease), 1);
    assert.equal((await second.query("COMMIT")).command, "COMMIT");
    const { rows } = await setup.query(
      `SELECT generation, token, owner, offer_open FROM ${dispatch} WHERE id = $1`,
      [booking],
    );
    assert.deepEqual(rows, [{ ...newLease, offer_open: true }]);
  } finally {
    try {
      await first.query("ROLLBACK");
    } finally {
      try {
        await Promise.allSettled([waitingOffer]);
        await second.end();
      } finally {
        await setup.query(
          `DROP TABLE IF EXISTS ${dispatch}; DROP SCHEMA ${schema}`,
        );
      }
    }
  }
}

async function checkPartnerOfferCapacity(admin, setup, first, runtimeUrl) {
  const schema = `fixture_offers_${randomUUID().replaceAll("-", "")}`;
  const guards = `${schema}.partner_guards`;
  const holds = `${schema}.offer_holds`;
  const partner = randomUUID();
  const otherPartner = randomUUID();
  const firstBooking = randomUUID();
  const nextBooking = randomUUID();
  const independentBooking = randomUUID();
  const second = new Client({
    connectionString: runtimeUrl,
    connectionTimeoutMillis: 2000,
    statement_timeout: 8000,
  });

  async function lockPartner(client, partnerId) {
    const { rows } = await client.query(
      `SELECT capacity FROM ${guards} WHERE partner_id = $1 FOR UPDATE`,
      [partnerId],
    );
    assert.equal(rows.length, 1);
    return rows[0].capacity;
  }

  // Synthetic capacity primitive. The hold count spans slots for a partner.
  async function openHold(client, partnerId, booking, slot) {
    const capacity = await lockPartner(client, partnerId);
    const result = await client.query(
      `INSERT INTO ${holds} (booking_id, partner_id, slot)
       SELECT $1, $2, $3 WHERE (
         SELECT count(*) FROM ${holds} WHERE partner_id = $2 AND released_by IS NULL
       ) < $4`,
      [booking, partnerId, slot, capacity],
    );
    return result.rowCount;
  }

  await setup.query(`CREATE SCHEMA ${schema}`);
  let waitingHold;
  try {
    await setup.query(`
      CREATE TABLE ${guards} (partner_id uuid PRIMARY KEY, capacity integer NOT NULL);
      CREATE TABLE ${holds} (
        booking_id uuid PRIMARY KEY, partner_id uuid NOT NULL REFERENCES ${guards} (partner_id),
        slot time NOT NULL, released_by text
      );
      GRANT USAGE ON SCHEMA ${schema} TO ordelan_runtime;
      GRANT SELECT, UPDATE (partner_id) ON ${guards} TO ordelan_runtime;
      GRANT SELECT, INSERT, UPDATE (released_by) ON ${holds} TO ordelan_runtime;
    `);
    await setup.query(`INSERT INTO ${guards} VALUES ($1, 1), ($2, 1)`, [
      partner,
      otherPartner,
    ]);
    await second.connect();
    await first.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    assert.equal(await openHold(first, partner, firstBooking, "10:00"), 1);
    await second.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    waitingHold = openHold(second, partner, nextBooking, "11:00");
    void waitingHold.catch(() => {});
    await waitForTransactionBlock(admin, second.processID, first.processID);
    assert.equal((await first.query("COMMIT")).command, "COMMIT");
    assert.equal(await waitingHold, 0);
    assert.equal(
      await openHold(second, otherPartner, independentBooking, "11:00"),
      1,
    );
    assert.equal((await second.query("COMMIT")).command, "COMMIT");

    await first.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    await lockPartner(first, partner);
    const release = await first.query(
      `UPDATE ${holds} SET released_by = 'declined'
       WHERE booking_id = $1 AND partner_id = $2 AND released_by IS NULL`,
      [firstBooking, partner],
    );
    assert.equal(release.rowCount, 1);
    assert.equal((await first.query("COMMIT")).command, "COMMIT");
    await second.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    assert.equal(await openHold(second, partner, nextBooking, "11:00"), 1);
    assert.equal((await second.query("COMMIT")).command, "COMMIT");

    const { rows } = await setup.query(
      `SELECT booking_id, partner_id, slot::text, released_by FROM ${holds}
       ORDER BY slot, partner_id`,
    );
    const expected = [
      {
        booking_id: firstBooking,
        partner_id: partner,
        slot: "10:00:00",
        released_by: "declined",
      },
      {
        booking_id: nextBooking,
        partner_id: partner,
        slot: "11:00:00",
        released_by: null,
      },
      {
        booking_id: independentBooking,
        partner_id: otherPartner,
        slot: "11:00:00",
        released_by: null,
      },
    ];
    assert.deepEqual(
      rows,
      expected.sort(
        (a, b) =>
          a.slot.localeCompare(b.slot) ||
          a.partner_id.localeCompare(b.partner_id),
      ),
    );
  } finally {
    try {
      await first.query("ROLLBACK");
    } finally {
      try {
        await Promise.allSettled([waitingHold]);
        await second.end();
      } finally {
        await setup.query(
          `DROP TABLE IF EXISTS ${holds}, ${guards}; DROP SCHEMA ${schema}`,
        );
      }
    }
  }
}

async function checkOfferCancellationRace(admin, setup, first, runtimeUrl) {
  const schema = `fixture_cancel_${randomUUID().replaceAll("-", "")}`;
  const bookings = `${schema}.bookings`;
  const offers = `${schema}.offers`;
  const reservations = `${schema}.reservations`;
  const second = new Client({
    connectionString: runtimeUrl,
    connectionTimeoutMillis: 2000,
    statement_timeout: 8000,
  });

  // Both synthetic commands recheck the pending booking while holding its lock.
  // Cancellation here only applies to pending bookings.
  async function transition(client, booking, nextStatus) {
    const locked = await client.query(
      `SELECT status FROM ${bookings} WHERE id = $1 FOR UPDATE`,
      [booking],
    );
    assert.equal(locked.rowCount, 1);
    if (locked.rows[0].status !== "pending") return false;

    const accepted = nextStatus === "assigned";
    const offer = await client.query(
      `UPDATE ${offers} SET status = $2
       WHERE booking_id = $1 AND status = 'open' RETURNING partner_id`,
      [booking, accepted ? "accepted" : "closed"],
    );
    assert.equal(offer.rowCount, 1);
    if (accepted) {
      await client.query(
        `INSERT INTO ${reservations} (booking_id, partner_id) VALUES ($1, $2)`,
        [booking, offer.rows[0].partner_id],
      );
    }
    await client.query(`UPDATE ${bookings} SET status = $2 WHERE id = $1`, [
      booking,
      nextStatus,
    ]);
    return true;
  }

  async function readState(booking) {
    const { rows } = await setup.query(
      `SELECT b.status AS booking_status, o.status AS offer_status,
              r.partner_id AS reserved_partner
       FROM ${bookings} b JOIN ${offers} o ON o.booking_id = b.id
       LEFT JOIN ${reservations} r ON r.booking_id = b.id
       WHERE b.id = $1`,
      [booking],
    );
    return rows;
  }

  await setup.query(`CREATE SCHEMA ${schema}`);
  let waiting;
  try {
    await setup.query(`
      CREATE TABLE ${bookings} (id uuid PRIMARY KEY, status text NOT NULL);
      CREATE TABLE ${offers} (
        booking_id uuid PRIMARY KEY REFERENCES ${bookings} (id),
        partner_id uuid NOT NULL, status text NOT NULL
      );
      CREATE TABLE ${reservations} (
        booking_id uuid PRIMARY KEY REFERENCES ${bookings} (id), partner_id uuid NOT NULL
      );
      GRANT USAGE ON SCHEMA ${schema} TO ordelan_runtime;
      GRANT SELECT, UPDATE (status) ON ${bookings}, ${offers} TO ordelan_runtime;
      GRANT INSERT ON ${reservations} TO ordelan_runtime;
    `);
    await second.connect();
    for (const [winner, loser] of [
      ["cancelled", "assigned"],
      ["assigned", "cancelled"],
    ]) {
      const booking = randomUUID();
      const partner = randomUUID();
      await setup.query(`INSERT INTO ${bookings} VALUES ($1, 'pending')`, [
        booking,
      ]);
      await setup.query(`INSERT INTO ${offers} VALUES ($1, $2, 'open')`, [
        booking,
        partner,
      ]);

      await first.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      assert.equal(await transition(first, booking, winner), true);
      await second.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      waiting = transition(second, booking, loser);
      void waiting.catch(() => {});
      await waitForTransactionBlock(admin, second.processID, first.processID);
      assert.deepEqual(await readState(booking), [
        {
          booking_status: "pending",
          offer_status: "open",
          reserved_partner: null,
        },
      ]);

      assert.equal((await first.query("COMMIT")).command, "COMMIT");
      assert.equal(await waiting, false);
      assert.equal((await second.query("COMMIT")).command, "COMMIT");
      const accepted = winner === "assigned";
      assert.deepEqual(await readState(booking), [
        {
          booking_status: winner,
          offer_status: accepted ? "accepted" : "closed",
          reserved_partner: accepted ? partner : null,
        },
      ]);
    }
  } finally {
    try {
      await first.query("ROLLBACK");
    } finally {
      try {
        await Promise.allSettled([waiting]);
        await second.end();
      } finally {
        await setup.query(
          `DROP TABLE IF EXISTS ${reservations}, ${offers}, ${bookings}; DROP SCHEMA ${schema}`,
        );
      }
    }
  }
}

async function checkRescheduleOfferRace(admin, setup, first, runtimeUrl) {
  const schema = `fixture_reschedule_${randomUUID().replaceAll("-", "")}`;
  const bookings = `${schema}.bookings`;
  const offers = `${schema}.offers`;
  const reservations = `${schema}.reservations`;
  const originalSlot = "10:00:00";
  const newSlot = "11:00:00";
  const second = new Client({
    connectionString: runtimeUrl,
    connectionTimeoutMillis: 2000,
    statement_timeout: 8000,
  });

  async function lockBooking(client, id) {
    const { rows } = await client.query(
      `SELECT generation, slot::text, assigned FROM ${bookings} WHERE id = $1 FOR UPDATE`,
      [id],
    );
    assert.equal(rows.length, 1);
    return rows[0];
  }

  // These synthetic commands cover pending requests and existing offers.
  async function reschedule(client, id) {
    const booking = await lockBooking(client, id);
    if (booking.assigned) return false;
    await client.query(
      `UPDATE ${bookings} SET generation = generation + 1, slot = $2 WHERE id = $1`,
      [id, newSlot],
    );
    const result = await client.query(
      `UPDATE ${offers} SET state = 'closed' WHERE booking_id = $1 AND generation = $2 AND state = 'open'`,
      [id, booking.generation],
    );
    assert.equal(result.rowCount, 1);
    return true;
  }

  async function acceptOriginalOffer(client, id) {
    const booking = await lockBooking(client, id);
    if (booking.assigned || booking.generation !== 1) return false;
    const { rows } = await client.query(
      `UPDATE ${offers} SET state = 'accepted' WHERE booking_id = $1 AND generation = $2 AND state = 'open'
       RETURNING partner_id`,
      [id, booking.generation],
    );
    assert.equal(rows.length, 1);
    await client.query(`UPDATE ${bookings} SET assigned = true WHERE id = $1`, [
      id,
    ]);
    await client.query(
      `INSERT INTO ${reservations} (booking_id, partner_id, slot) VALUES ($1, $2, $3)`,
      [id, rows[0].partner_id, booking.slot],
    );
    return true;
  }

  await setup.query(`CREATE SCHEMA ${schema}`);
  let waiting;
  try {
    await setup.query(`
      CREATE TABLE ${bookings} (id uuid PRIMARY KEY, generation integer NOT NULL, slot time NOT NULL, assigned boolean NOT NULL DEFAULT false);
      CREATE TABLE ${offers} (
        booking_id uuid REFERENCES ${bookings} (id), generation integer,
        partner_id uuid NOT NULL, state text NOT NULL, PRIMARY KEY (booking_id, generation)
      );
      CREATE TABLE ${reservations} (
        booking_id uuid PRIMARY KEY REFERENCES ${bookings} (id), partner_id uuid NOT NULL, slot time NOT NULL
      );
      GRANT USAGE ON SCHEMA ${schema} TO ordelan_runtime;
      GRANT SELECT, UPDATE (generation, slot, assigned) ON ${bookings} TO ordelan_runtime;
      GRANT SELECT, UPDATE (state) ON ${offers} TO ordelan_runtime;
      GRANT INSERT ON ${reservations} TO ordelan_runtime;
    `);
    await second.connect();
    for (const rescheduleWins of [true, false]) {
      const id = randomUUID();
      const partner = randomUUID();
      await setup.query(
        `INSERT INTO ${bookings} (id, generation, slot) VALUES ($1, 1, $2)`,
        [id, originalSlot],
      );
      await setup.query(`INSERT INTO ${offers} VALUES ($1, 1, $2, 'open')`, [
        id,
        partner,
      ]);
      const [winner, loser] = rescheduleWins
        ? [reschedule, acceptOriginalOffer]
        : [acceptOriginalOffer, reschedule];
      await first.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      assert.equal(await winner(first, id), true);
      await second.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      waiting = loser(second, id);
      void waiting.catch(() => {});
      await waitForTransactionBlock(admin, second.processID, first.processID);
      assert.equal((await first.query("COMMIT")).command, "COMMIT");
      assert.equal(await waiting, false);
      assert.equal((await second.query("COMMIT")).command, "COMMIT");

      const { rows } = await setup.query(
        `SELECT b.generation, b.slot::text, b.assigned, o.state AS old_offer,
                r.partner_id AS reserved_partner, r.slot::text AS reserved_slot
         FROM ${bookings} b JOIN ${offers} o ON o.booking_id = b.id AND o.generation = 1
         LEFT JOIN ${reservations} r ON r.booking_id = b.id WHERE b.id = $1`,
        [id],
      );
      assert.deepEqual(rows, [
        {
          generation: rescheduleWins ? 2 : 1,
          slot: rescheduleWins ? newSlot : originalSlot,
          assigned: !rescheduleWins,
          old_offer: rescheduleWins ? "closed" : "accepted",
          reserved_partner: rescheduleWins ? null : partner,
          reserved_slot: rescheduleWins ? null : originalSlot,
        },
      ]);
    }
  } finally {
    try {
      await first.query("ROLLBACK");
    } finally {
      try {
        await Promise.allSettled([waiting]);
        await second.end();
      } finally {
        await setup.query(
          `DROP TABLE IF EXISTS ${reservations}, ${offers}, ${bookings}; DROP SCHEMA ${schema}`,
        );
      }
    }
  }
}

async function checkRequestIdempotency(admin, setup, first, runtimeUrl) {
  const schema = `fixture_request_${randomUUID().replaceAll("-", "")}`;
  const records = `${schema}.records`;
  const effects = `${schema}.effects`;
  const actor = randomUUID();
  const target = randomUUID();
  const hash = (version) =>
    createHash("sha256")
      .update(JSON.stringify({ target, version }))
      .digest("hex");
  const originalHash = hash(1);
  const changedHash = hash(2);
  const second = new Client({
    connectionString: runtimeUrl,
    connectionTimeoutMillis: 2000,
    statement_timeout: 8000,
  });

  // The caller owns the transaction. This fixture stores a result reference,
  // so the same key and request hash can return it without repeating the write.
  async function apply(client, key, requestHash) {
    const scope = [actor, "synthetic-update", key];
    const resultId = randomUUID();
    const claim = await client.query(
      `INSERT INTO ${records} (actor, operation, request_key, request_hash, result_id)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
      [...scope, requestHash, resultId],
    );
    if (claim.rowCount === 1) {
      await client.query(
        `INSERT INTO ${effects} (request_key, result_id) VALUES ($1, $2)`,
        [key, resultId],
      );
      return { outcome: "applied", resultId };
    }
    // READ COMMITTED takes a new snapshot after the conflicting insert waits.
    const existing = await client.query(
      `SELECT request_hash, result_id FROM ${records}
       WHERE actor = $1 AND operation = $2 AND request_key = $3`,
      scope,
    );
    assert.equal(existing.rowCount, 1);
    const row = existing.rows[0];
    if (row.request_hash !== requestHash) return { outcome: "conflict" };
    return { outcome: "replayed", resultId: row.result_id };
  }

  await setup.query(`CREATE SCHEMA ${schema}`);
  let pending;
  try {
    await setup.query(`
      CREATE TABLE ${records} (
        actor uuid NOT NULL, operation text NOT NULL, request_key uuid NOT NULL,
        request_hash text NOT NULL, result_id uuid NOT NULL,
        PRIMARY KEY (actor, operation, request_key)
      );
      CREATE TABLE ${effects} (request_key uuid NOT NULL, result_id uuid PRIMARY KEY);
      GRANT USAGE ON SCHEMA ${schema} TO ordelan_runtime;
      GRANT SELECT, INSERT ON ${records} TO ordelan_runtime;
      GRANT INSERT ON ${effects} TO ordelan_runtime;
    `);
    await second.connect();
    for (const completion of ["COMMIT", "ROLLBACK"]) {
      const key = randomUUID();
      await first.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      const original = await apply(first, key, originalHash);
      assert.equal(original.outcome, "applied");

      await second.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      pending = apply(second, key, originalHash);
      void pending.catch(() => {});
      await waitForTransactionBlock(admin, second.processID, first.processID);
      assert.equal((await first.query(completion)).command, completion);
      const retry = await pending;
      if (completion === "COMMIT") {
        assert.deepEqual(retry, {
          outcome: "replayed",
          resultId: original.resultId,
        });
      } else {
        assert.equal(retry.outcome, "applied");
        assert.notEqual(retry.resultId, original.resultId);
      }
      assert.equal((await second.query("COMMIT")).command, "COMMIT");
      await first.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      assert.deepEqual(await apply(first, key, changedHash), {
        outcome: "conflict",
      });
      assert.equal((await first.query("COMMIT")).command, "COMMIT");

      const receipt = await setup.query(
        `SELECT request_hash, result_id FROM ${records} WHERE request_key = $1`,
        [key],
      );
      assert.deepEqual(receipt.rows, [
        { request_hash: originalHash, result_id: retry.resultId },
      ]);
      const persisted = await setup.query(
        `SELECT result_id FROM ${effects} WHERE request_key = $1`,
        [key],
      );
      assert.deepEqual(persisted.rows, [{ result_id: retry.resultId }]);
    }
  } finally {
    try {
      await first.query("ROLLBACK");
    } finally {
      try {
        await Promise.allSettled([pending]);
        await second.end();
      } finally {
        await setup.query(
          `DROP TABLE IF EXISTS ${effects}, ${records}; DROP SCHEMA ${schema}`,
        );
      }
    }
  }
}

async function checkConsumerDeduplication(
  admin,
  migrator,
  runtime,
  probe,
  adminConnection,
) {
  const eventId = randomUUID();
  const primaryConsumer = "fixture-primary";
  const otherConsumer = "fixture-secondary";
  const rollbackConsumer = "fixture-retry";
  const racedRollbackConsumer = "fixture-contended-retry";
  const claimReceipt = (client, consumer) =>
    client.query(
      `INSERT INTO ordelan.consumed_events (consumer, event_id)
       VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [consumer, eventId],
    );
  const applyDelivery = async (client, consumer) => {
    const { rowCount } = await claimReceipt(client, consumer);
    if (rowCount === 0) return false;
    assert.equal(rowCount, 1);
    await client.query(
      `INSERT INTO ordelan.t12_projection_fixture (consumer, event_id)
       VALUES ($1, $2)`,
      [consumer, eventId],
    );
    return true;
  };
  const assertDeliveryCounts = async (consumer, expected) => {
    const { rows } = await migrator.query(
      `SELECT
         (SELECT count(*)::integer FROM ordelan.consumed_events
          WHERE consumer = $1 AND event_id = $2) AS receipts,
         (SELECT count(*)::integer FROM ordelan.t12_projection_fixture
          WHERE consumer = $1 AND event_id = $2) AS effects`,
      [consumer, eventId],
    );
    assert.deepEqual(rows, [{ receipts: expected, effects: expected }]);
  };

  const { rows: acl } = await admin.query(`
    SELECT c.relowner::regrole::text AS owner,
           EXISTS(SELECT 1 FROM aclexplode(c.relacl) WHERE grantee <> c.relowner) AS other_grants
    FROM pg_class c WHERE c.oid = 'ordelan.consumed_events'::regclass
  `);
  assert.deepEqual(acl, [{ owner: "ordelan_migrator", other_grants: false }]);
  for (const client of [runtime, probe]) {
    await assert.rejects(claimReceipt(client, primaryConsumer), {
      code: "42501",
    });
    await assert.rejects(
      client.query("SELECT * FROM ordelan.consumed_events"),
      {
        code: "42501",
      },
    );
  }

  await admin.query(`
    BEGIN;
    CREATE ROLE ordelan_t12_consumer_fixture NOLOGIN;
    CREATE TABLE ordelan.t12_projection_fixture (consumer text NOT NULL, event_id uuid NOT NULL);
    ALTER TABLE ordelan.t12_projection_fixture OWNER TO ordelan_migrator;
    GRANT USAGE ON SCHEMA ordelan TO ordelan_t12_consumer_fixture;
    GRANT INSERT ON ordelan.consumed_events, ordelan.t12_projection_fixture
      TO ordelan_t12_consumer_fixture;
    COMMIT;
  `);

  const writer = new Client({
    ...adminConnection,
    connectionTimeoutMillis: 1000,
    statement_timeout: 8000,
  });
  const contender = new Client({
    ...adminConnection,
    connectionTimeoutMillis: 1000,
    statement_timeout: 8000,
  });
  const connected = [];
  try {
    await runtime.query(
      `INSERT INTO ordelan.outbox_events (event_id, aggregate_id, sequence, payload)
       VALUES ($1, $2, 1, '{"type":"fixture.delivered","version":1,"data":{}}')`,
      [eventId, randomUUID()],
    );
    for (const client of [writer, contender]) {
      await client.connect();
      connected.push(client);
      await client.query("SET ROLE ordelan_t12_consumer_fixture");
      const identity = await client.query("SELECT current_user AS role");
      assert.deepEqual(identity.rows, [
        { role: "ordelan_t12_consumer_fixture" },
      ]);
    }

    for (const statement of [
      "SELECT * FROM ordelan.consumed_events",
      "UPDATE ordelan.consumed_events SET consumer = 'fixture-rewritten'",
      "DELETE FROM ordelan.consumed_events",
      "SELECT * FROM ordelan_meta.migration_journal",
    ]) {
      await assert.rejects(writer.query(statement), { code: "42501" });
    }
    await assert.rejects(claimReceipt(writer, " "), { code: "23514" });

    // The contender's INSERT is blocked by the uncommitted receipt in each race.
    for (const [consumer, writerCommits] of [
      [primaryConsumer, true],
      [racedRollbackConsumer, false],
    ]) {
      await writer.query("BEGIN");
      await contender.query("BEGIN");
      assert.equal(await applyDelivery(writer, consumer), true);
      await assertDeliveryCounts(consumer, 0);

      const competingDelivery = applyDelivery(contender, consumer);
      // Observe early rejection while waiting on the server-side lock barrier.
      void competingDelivery.catch(() => {});
      try {
        await waitForTransactionBlock(
          admin,
          contender.processID,
          writer.processID,
        );
        await writer.query(writerCommits ? "COMMIT" : "ROLLBACK");
        assert.equal(await competingDelivery, !writerCommits);
        await assertDeliveryCounts(consumer, writerCommits ? 1 : 0);
        await contender.query("COMMIT");
      } finally {
        await writer.query("ROLLBACK");
        await competingDelivery.catch(() => {});
      }
      await assertDeliveryCounts(consumer, 1);
    }

    await writer.query("BEGIN");
    assert.equal(await applyDelivery(writer, primaryConsumer), false);
    assert.equal(await applyDelivery(writer, otherConsumer), true);
    await writer.query("COMMIT");
    await assertDeliveryCounts(primaryConsumer, 1);
    await assertDeliveryCounts(otherConsumer, 1);

    await writer.query("BEGIN");
    assert.equal((await claimReceipt(writer, rollbackConsumer)).rowCount, 1);
    await writer.query("ROLLBACK");
    await assertDeliveryCounts(rollbackConsumer, 0);

    await writer.query("BEGIN");
    assert.equal(await applyDelivery(writer, rollbackConsumer), true);
    await writer.query("COMMIT");
    await assertDeliveryCounts(rollbackConsumer, 1);
  } finally {
    await Promise.all(connected.map((client) => client.end()));
    await migrator.query(
      "DELETE FROM ordelan.consumed_events WHERE event_id = $1",
      [eventId],
    );
    await migrator.query(
      "DELETE FROM ordelan.outbox_events WHERE event_id = $1",
      [eventId],
    );
    await admin.query(`
      BEGIN;
      DROP TABLE ordelan.t12_projection_fixture;
      DROP OWNED BY ordelan_t12_consumer_fixture;
      DROP ROLE ordelan_t12_consumer_fixture;
      COMMIT;
    `);
  }
}

async function checkIdentityTables(t, admin, migrator, runtime, probe) {
  const [userA, userB, customer, adminRole, subject, absent, unknownRole] =
    Array.from({ length: 7 }, () => randomUUID());
  const issuerA = "https://identity-a.example.invalid/auth/v1";
  const issuerB = "https://identity-b.example.invalid/auth/v1";

  const tables = ["auth_identities", "roles", "user_roles", "users"];
  const access = await admin.query(
    `SELECT c.relname AS table_name, c.relowner::regrole::text AS owner,
            ARRAY(SELECT p.privilege_type FROM aclexplode(c.relacl) p
                  JOIN pg_roles r ON r.oid = p.grantee
                  WHERE r.rolname = 'ordelan_runtime' ORDER BY p.privilege_type) AS runtime_grants,
            EXISTS(SELECT 1 FROM aclexplode(c.relacl) p
                   WHERE p.grantee = 0 OR p.grantee = 'ordelan_probe'::regrole) AS forbidden_grant
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'ordelan' AND c.relname = ANY($1)
     ORDER BY c.relname`,
    [tables],
  );
  assert.deepEqual(
    access.rows,
    tables.map((table) => ({
      table_name: table,
      owner: "ordelan_migrator",
      runtime_grants: ["SELECT"],
      forbidden_grant: false,
    })),
  );
  for (const table of tables) {
    await assert.rejects(probe.query(`SELECT * FROM ordelan.${table}`), {
      code: "42501",
    });
  }

  try {
    await migrator.query(
      "INSERT INTO ordelan.users (id, status) VALUES ($1, 'active'), ($2, 'active')",
      [userA, userB],
    );
    await migrator.query(
      "INSERT INTO ordelan.roles (id, code) VALUES ($1, 'customer'), ($2, 'admin')",
      [customer, adminRole],
    );
    await migrator.query(
      "INSERT INTO ordelan.auth_identities (user_id, issuer, subject) VALUES ($1, $3, $5), ($2, $4, $5)",
      [userA, userB, issuerA, issuerB, subject],
    );
    await migrator.query(
      "INSERT INTO ordelan.user_roles (user_id, role_id) VALUES ($1, $3), ($2, $4)",
      [userA, userB, customer, adminRole],
    );

    const mapped = await runtime.query(
      `SELECT a.issuer, u.id AS user_id, u.status, r.code
       FROM ordelan.auth_identities a
       JOIN ordelan.users u ON u.id = a.user_id
       JOIN ordelan.user_roles ur ON ur.user_id = u.id
       JOIN ordelan.roles r ON r.id = ur.role_id
       WHERE a.issuer IN ($1, $2) AND a.subject = $3 ORDER BY a.issuer`,
      [issuerA, issuerB, subject],
    );
    assert.deepEqual(mapped.rows, [
      { issuer: issuerA, user_id: userA, status: "active", code: "customer" },
      { issuer: issuerB, user_id: userB, status: "active", code: "admin" },
    ]);

    const identityInsert =
      "INSERT INTO ordelan.auth_identities (user_id, issuer, subject) VALUES ($1, $2, $3)";
    const membershipInsert =
      "INSERT INTO ordelan.user_roles (user_id, role_id) VALUES ($1, $2)";
    await assert.rejects(
      migrator.query(identityInsert, [userB, issuerA, subject]),
      { code: "23505" },
    );
    await assert.rejects(
      migrator.query(identityInsert, [absent, issuerA, absent]),
      { code: "23503" },
    );
    await assert.rejects(migrator.query(membershipInsert, [absent, customer]), {
      code: "23503",
    });
    await assert.rejects(migrator.query(membershipInsert, [userA, absent]), {
      code: "23503",
    });
    await assert.rejects(migrator.query(membershipInsert, [userA, customer]), {
      code: "23505",
    });
    await assert.rejects(
      migrator.query("DELETE FROM ordelan.users WHERE id = $1", [userA]),
      { code: "23503" },
    );
    await assert.rejects(
      migrator.query("DELETE FROM ordelan.roles WHERE id = $1", [customer]),
      { code: "23503" },
    );

    await assert.rejects(runtime.query(membershipInsert, [userA, adminRole]), {
      code: "42501",
    });
    await assert.rejects(
      runtime.query(
        "UPDATE ordelan.user_roles SET role_id = $1 WHERE user_id = $2",
        [adminRole, userA],
      ),
      { code: "42501" },
    );
    await assert.rejects(
      runtime.query("DELETE FROM ordelan.user_roles WHERE user_id = $1", [
        userA,
      ]),
      { code: "42501" },
    );
    await assert.rejects(
      runtime.query("ALTER TABLE ordelan.user_roles ADD COLUMN forbidden text"),
      { code: "42501" },
    );
    assert.deepEqual(
      (
        await runtime.query(
          "SELECT role_id FROM ordelan.user_roles WHERE user_id = $1",
          [userA],
        )
      ).rows,
      [{ role_id: customer }],
    );
    await t.test(
      "signed protected requests use current PostgreSQL roles and bound session state",
      () =>
        checkPostgresAuthState(migrator, {
          userA,
          userB,
          customer,
          adminRole,
          unknownRole,
          subject,
          issuerA,
          issuerB,
          absent,
        }),
    );
  } finally {
    const users = [userA, userB];
    await migrator.query(
      "DELETE FROM ordelan.user_roles WHERE user_id = ANY($1)",
      [users],
    );
    await migrator.query(
      "DELETE FROM ordelan.auth_identities WHERE user_id = ANY($1)",
      [users],
    );
    await migrator.query("DELETE FROM ordelan.roles WHERE id = ANY($1)", [
      [customer, adminRole, unknownRole],
    ]);
    await migrator.query("DELETE FROM ordelan.users WHERE id = ANY($1)", [
      users,
    ]);
  }
}

async function openProtectedFixture(issuer, jwk, trustedState) {
  class ProtectedController {
    customer(request) {
      return request.actor;
    }
    admin(request) {
      return request.actor;
    }
  }
  Controller("fixture")(ProtectedController);
  for (const role of ["customer", "admin"]) {
    const handler = Object.getOwnPropertyDescriptor(
      ProtectedController.prototype,
      role,
    );
    Get(role)(ProtectedController.prototype, role, handler);
    Req()(ProtectedController.prototype, role, 0);
    RequireApplicationRole(role)(ProtectedController.prototype, role, handler);
  }

  class ProtectedFixtureModule {}
  Module({
    imports: [
      AuthModule.register({
        supabaseUrl: new URL(issuer).origin,
        trustedState,
        async fetchJwks(url) {
          assert.equal(url, `${issuer}/.well-known/jwks.json`);
          return globalThis.Response.json({ keys: [jwk] });
        },
      }),
    ],
    controllers: [ProtectedController],
  })(ProtectedFixtureModule);

  const app = await NestFactory.create(
    ProtectedFixtureModule,
    new FastifyAdapter(),
    { logger: false, abortOnError: false },
  );
  try {
    await app.init();
    const server = app.getHttpAdapter().getInstance();
    await server.ready();
    return {
      close: () => app.close(),
      get: (role, token) =>
        server.inject({
          method: "GET",
          url: `/fixture/${role}`,
          headers: { authorization: `Bearer ${token}` },
        }),
    };
  } catch (error) {
    await app.close();
    throw error;
  }
}

function expectAuthError(response, status) {
  const messages = {
    401: { code: "UNAUTHENTICATED", message: "Authentication required" },
    403: { code: "FORBIDDEN", message: "Access denied" },
    503: { code: "SERVICE_UNAVAILABLE", message: "Service is unavailable" },
  };
  assert.equal(response.statusCode, status);
  const body = response.json();
  assert.match(body.error.requestId, /.+/);
  assert.deepEqual(body, {
    error: { ...messages[status], requestId: body.error.requestId },
  });
}

async function checkPostgresAuthState(migrator, fixture) {
  const {
    userA,
    userB,
    customer,
    adminRole,
    unknownRole,
    subject,
    issuerA,
    issuerB,
    absent,
  } = fixture;
  const database = new Client({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 1000,
  });
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = {
    ...(await exportJWK(publicKey)),
    kid: "postgres-auth-fixture",
    alg: "ES256",
  };

  // The database resolves application identity and roles. Only the provider session facts are synthetic.
  const currentSession = (issuer, providerSubject = subject) => ({
    issuer,
    subject: providerSubject,
    expiresAt: Date.now() + 300_000,
    revoked: false,
  });
  const sessionA = randomUUID();
  const sessionB = randomUUID();
  const expired = randomUUID();
  const revoked = randomUUID();
  const unmapped = randomUUID();
  const sessions = new Map([
    [sessionA, currentSession(issuerA)],
    [sessionB, currentSession(issuerB)],
    [expired, { ...currentSession(issuerA), expiresAt: Date.now() - 1000 }],
    [revoked, { ...currentSession(issuerA), revoked: true }],
    [unmapped, currentSession(issuerA, absent)],
  ]);
  let sessionSourceUnavailable = false;
  const state = new PostgresAuthState(database, async (requested) => {
    if (sessionSourceUnavailable)
      throw new Error("synthetic session source detail");
    const session = sessions.get(requested.sessionId);
    return Boolean(
      session &&
      session.issuer === requested.issuer &&
      session.subject === requested.subject &&
      session.expiresAt > Date.now() &&
      !session.revoked,
    );
  });
  function sign(
    issuer,
    sessionId,
    { providerSubject = subject, aal = "aal2" } = {},
  ) {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({ session_id: sessionId, aal, role: "admin" })
      .setProtectedHeader({ alg: "ES256", kid: jwk.kid })
      .setIssuer(issuer)
      .setAudience("authenticated")
      .setSubject(providerSubject)
      .setIssuedAt(now - 5)
      .setExpirationTime(now + 300)
      .sign(privateKey);
  }

  let apiA;
  let apiB;
  let connected = false;
  try {
    await database.connect();
    connected = true;
    assert.deepEqual(
      (await database.query("SELECT current_user AS role")).rows,
      [{ role: "ordelan_runtime" }],
    );
    apiA = await openProtectedFixture(issuerA, jwk, state);
    apiB = await openProtectedFixture(issuerB, jwk, state);
    const credentialA = await sign(issuerA, sessionA);
    const credentialB = await sign(issuerB, sessionB);

    const customerResponse = await apiA.get("customer", credentialA);
    assert.equal(customerResponse.statusCode, 200);
    assert.deepEqual(customerResponse.json(), { userId: userA });
    const adminResponse = await apiB.get("admin", credentialB);
    assert.equal(adminResponse.statusCode, 200);
    assert.deepEqual(adminResponse.json(), { userId: userB });

    expectAuthError(await apiA.get("admin", credentialA), 403);
    expectAuthError(
      await apiB.get("admin", await sign(issuerB, sessionB, { aal: "aal1" })),
      403,
    );
    expectAuthError(
      await apiA.get(
        "customer",
        await sign(issuerA, unmapped, { providerSubject: absent }),
      ),
      401,
    );
    expectAuthError(
      await apiA.get(
        "customer",
        await sign(issuerA, sessionA, { providerSubject: absent }),
      ),
      401,
    );
    for (const invalid of [sessionB, expired, revoked, randomUUID()]) {
      expectAuthError(
        await apiA.get("customer", await sign(issuerA, invalid)),
        401,
      );
    }

    await migrator.query(
      "UPDATE ordelan.users SET status = 'inactive' WHERE id = $1",
      [userA],
    );
    expectAuthError(await apiA.get("customer", credentialA), 401);
    await migrator.query(
      "UPDATE ordelan.users SET status = 'active' WHERE id = $1",
      [userA],
    );
    await migrator.query(
      "UPDATE ordelan.user_roles SET role_id = $1 WHERE user_id = $2 AND role_id = $3",
      [adminRole, userA, customer],
    );
    expectAuthError(await apiA.get("customer", credentialA), 403);
    const promoted = await apiA.get("admin", credentialA);
    assert.equal(promoted.statusCode, 200);
    assert.deepEqual(promoted.json(), { userId: userA });

    await migrator.query("DELETE FROM ordelan.user_roles WHERE user_id = $1", [
      userA,
    ]);
    expectAuthError(await apiA.get("admin", credentialA), 403);
    await migrator.query(
      "INSERT INTO ordelan.roles (id, code) VALUES ($1, 'ADMIN')",
      [unknownRole],
    );
    await migrator.query(
      "INSERT INTO ordelan.user_roles (user_id, role_id) VALUES ($1, $2)",
      [userA, unknownRole],
    );
    expectAuthError(await apiA.get("admin", credentialA), 403);

    sessionSourceUnavailable = true;
    expectAuthError(await apiB.get("admin", credentialB), 503);
    sessionSourceUnavailable = false;
    await database.end();
    connected = false;
    expectAuthError(await apiB.get("admin", credentialB), 503);
  } finally {
    await Promise.all([
      apiA?.close(),
      apiB?.close(),
      connected ? database.end() : undefined,
    ]);
  }
}

test("migration advisory-lock acquisition times out before migration and retries after release", async () => {
  const adminPassword = process.env.ORDELAN_LOCAL_DB_ADMIN_PASSWORD;
  assert.ok(adminPassword, "Set ORDELAN_LOCAL_DB_ADMIN_PASSWORD");
  const repositoryRoot = resolve(import.meta.dirname, "../../..");
  const migrationScript = resolve(
    repositoryRoot,
    "packages/database/src/migrate.mjs",
  );
  const migrationUrl = process.env.DATABASE_MIGRATION_URL;
  assert.ok(migrationUrl, "Set DATABASE_MIGRATION_URL for ordelan_migrator");
  const lockKey = "ordelan:packages/database:migrations";
  const holder = new Client({
    host: process.env.PGHOST,
    port: Number(process.env.PGPORT ?? 5432),
    database: "ordelan_local",
    user: "ordelan_bootstrap",
    password: adminPassword,
  });
  let lockHeld = false;
  await holder.connect();

  try {
    await holder.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [
      lockKey,
    ]);
    lockHeld = true;
    const before = await holder.query(
      "SELECT count(*)::integer AS count FROM ordelan_meta.migration_journal",
    );
    const start = Date.now();
    const blocked = spawnSync(process.execPath, [migrationScript], {
      cwd: repositoryRoot,
      encoding: "utf8",
      timeout: 15000,
      env: { ...process.env, DATABASE_MIGRATION_URL: migrationUrl },
    });
    const elapsedMs = Date.now() - start;
    assert.equal(blocked.status, 1, blocked.stderr);
    assert.match(
      blocked.stderr,
      /Timed out acquiring the migration advisory lock after 5 seconds/,
    );
    assert.ok(elapsedMs >= 4500 && elapsedMs < 12000, `Elapsed ${elapsedMs}ms`);
    const afterTimeout = await holder.query(
      "SELECT count(*)::integer AS count FROM ordelan_meta.migration_journal",
    );
    assert.deepEqual(afterTimeout.rows, before.rows);

    const released = await holder.query(
      "SELECT pg_advisory_unlock(hashtextextended($1, 0)) AS released",
      [lockKey],
    );
    assert.deepEqual(released.rows, [{ released: true }]);
    lockHeld = false;
    const retry = spawnSync(process.execPath, [migrationScript], {
      cwd: repositoryRoot,
      encoding: "utf8",
      timeout: 15000,
      env: { ...process.env, DATABASE_MIGRATION_URL: migrationUrl },
    });
    assert.equal(retry.status, 0, retry.stderr);
    assert.doesNotMatch(retry.stderr, /lock timeout|Timed out acquiring/i);
    const afterRetry = await holder.query(
      "SELECT count(*)::integer AS count FROM ordelan_meta.migration_journal",
    );
    assert.deepEqual(afterRetry.rows, before.rows);
  } finally {
    if (lockHeld) {
      await holder.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [
        lockKey,
      ]);
    }
    await holder.end();
  }
});

function localWorkerClient(port, password, database = "ordelan_local") {
  return new Client({
    host: process.env.PGHOST,
    port,
    database,
    user: "ordelan_worker",
    password,
    connectionTimeoutMillis: 1000,
  });
}

async function checkWorkerLogin(worker) {
  const identity = await worker.query(
    "SELECT current_database() AS database, session_user AS login, current_user AS role, 1 AS ready",
  );
  assert.deepEqual(identity.rows, [
    {
      database: "ordelan_local",
      login: "ordelan_worker",
      role: "ordelan_worker",
      ready: 1,
    },
  ]);
}

test("local worker opt-in provisions a connection-only login", async (t) => {
  const workerPassword = process.env.ORDELAN_LOCAL_DB_WORKER_PASSWORD;
  const port = Number(process.env.PGPORT ?? 5432);
  const admin = new Client({
    user: "ordelan_bootstrap",
    password: process.env.ORDELAN_LOCAL_DB_ADMIN_PASSWORD,
    connectionTimeoutMillis: 1000,
  });
  await admin.connect();
  try {
    const { rows } = await admin.query(`
      SELECT r.rolcanlogin AS can_login,
             (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolinherit
              OR r.rolreplication OR r.rolbypassrls) AS elevated,
             EXISTS(SELECT FROM pg_auth_members m WHERE r.oid IN (m.member, m.roleid)) AS member,
             EXISTS(SELECT FROM pg_shdepend d WHERE d.refclassid = 'pg_authid'::regclass
                    AND d.refobjid = r.oid AND d.deptype = 'o') AS owns_objects,
             ARRAY(
               SELECT db.datname || ':' || p.privilege_type || ':' || p.is_grantable::text
               FROM pg_database db, LATERAL aclexplode(db.datacl) p
               WHERE p.grantee = r.oid ORDER BY db.datname, p.privilege_type
             ) AS database_grants,
             EXISTS(
               SELECT FROM pg_shdepend d WHERE d.refclassid = 'pg_authid'::regclass
                 AND d.refobjid = r.oid AND d.deptype = 'a' AND d.classid <> 'pg_database'::regclass
             ) AS other_grants,
             has_schema_privilege(r.oid, 'ordelan', 'USAGE') AS app_schema,
             has_schema_privilege(r.oid, 'ordelan_meta', 'USAGE') AS journal_schema
      FROM pg_roles r WHERE r.rolname = 'ordelan_worker'
    `);
    assert.deepEqual(
      rows,
      workerPassword
        ? [
            {
              can_login: true,
              elevated: false,
              member: false,
              owns_objects: false,
              database_grants: ["ordelan_local:CONNECT:false"],
              other_grants: false,
              app_schema: false,
              journal_schema: false,
            },
          ]
        : [],
    );
  } finally {
    await admin.end();
  }
  if (!workerPassword) {
    t.diagnostic("Worker opt-out: confirmed no worker role");
    return;
  }

  const worker = localWorkerClient(port, workerPassword);
  await worker.connect();
  try {
    await checkWorkerLogin(worker);
    for (const statement of [
      "SELECT * FROM ordelan_meta.migration_journal",
      "SELECT * FROM ordelan.outbox_events",
      "SELECT * FROM ordelan.consumed_events",
      "SELECT * FROM ordelan.users",
      "SELECT * FROM ordelan.auth_identities",
      "SELECT * FROM ordelan.user_roles",
      "SELECT * FROM ordelan.roles",
      "CREATE SCHEMA t13_worker_denied",
      "CREATE TABLE public.t13_worker_denied (id integer)",
      "CREATE TEMP TABLE t13_worker_denied (id integer)",
    ]) {
      await assert.rejects(worker.query(statement), { code: "42501" });
    }
  } finally {
    await worker.end();
  }
  const wrongPassword = localWorkerClient(
    port,
    process.env.ORDELAN_LOCAL_DB_APP_PASSWORD,
  );
  try {
    await assert.rejects(wrongPassword.connect(), { code: "28P01" });
  } finally {
    await wrongPassword.end();
  }
  for (const database of ["postgres", "template1"]) {
    const denied = localWorkerClient(port, workerPassword, database);
    try {
      await assert.rejects(denied.connect(), { code: "42501" });
    } finally {
      await denied.end();
    }
  }
  t.diagnostic("Worker opt-in: verified login and permission denials");
});

test("retained-volume repair and baseline upgrade preserve data and restore readiness", async (t) => {
  const bootstrapPassword = process.env.ORDELAN_LOCAL_DB_ADMIN_PASSWORD;
  assert.ok(bootstrapPassword, "Set ORDELAN_LOCAL_DB_ADMIN_PASSWORD");
  const repositoryRoot = resolve(import.meta.dirname, "../../..");
  const projectName = `ordelan-recovery-${process.pid}-${Date.now()}`;
  const recoveryPort = await availableLocalPort();
  const composeEnvironment = {
    ...process.env,
    ORDELAN_LOCAL_DB_HOST_PORT: String(recoveryPort),
  };
  const workerPassword = composeEnvironment.ORDELAN_LOCAL_DB_WORKER_PASSWORD;
  const composeArgs = [
    "compose",
    "-f",
    "infrastructure/compose.yml",
    "-p",
    projectName,
  ];
  let bootstrap;
  let bootstrapConnected = false;
  try {
    const started = spawnSync(
      "docker",
      [...composeArgs, "up", "-d", "--wait"],
      {
        cwd: repositoryRoot,
        encoding: "utf8",
        env: { ...composeEnvironment, ORDELAN_LOCAL_DB_WORKER_PASSWORD: "" },
        timeout: 120000,
      },
    );
    assert.equal(started.status, 0, started.stderr || started.error?.message);
    bootstrap = new Client({
      host: process.env.PGHOST,
      port: recoveryPort,
      database: "ordelan_local",
      user: "ordelan_bootstrap",
      password: bootstrapPassword,
      connectionTimeoutMillis: 1000,
    });
    await bootstrap.connect();
    bootstrapConnected = true;
    const recoveryMigrationUrl = new URL(process.env.DATABASE_MIGRATION_URL);
    recoveryMigrationUrl.port = String(recoveryPort);
    const migrationEnv = {
      ...composeEnvironment,
      DATABASE_MIGRATION_URL: recoveryMigrationUrl.href,
    };
    await runBaselineMigration(migrationEnv, journalEntries.slice(0, 1));
    const initialEntries = journalEntries.slice(0, 1);
    await assertMigrationJournal(bootstrap, initialEntries);
    const missingWorker = await bootstrap.query(
      "SELECT 1 FROM pg_roles WHERE rolname = 'ordelan_worker'",
    );
    assert.equal(missingWorker.rowCount, 0);
    const beforeUpgrade = await bootstrap.query(
      "SELECT to_regclass('ordelan.users') AS users",
    );
    assert.deepEqual(beforeUpgrade.rows, [{ users: null }]);
    await bootstrap.query(`
      CREATE TABLE ordelan.t02_recovery_fixture (id text PRIMARY KEY, label text NOT NULL);
      INSERT INTO ordelan.t02_recovery_fixture VALUES ('gbm-t02-recovery-fixture', 'synthetic retained row');
      GRANT TEMPORARY ON DATABASE ordelan_local TO PUBLIC;
      REASSIGN OWNED BY ordelan_probe, ordelan_migrator, ordelan_runtime TO ordelan_bootstrap;
      DROP OWNED BY ordelan_probe, ordelan_migrator, ordelan_runtime;
      DROP ROLE ordelan_probe, ordelan_migrator, ordelan_runtime;
      DROP EXTENSION postgis CASCADE;
      DROP EXTENSION btree_gist;
    `);

    const missingReady = await requestReadiness({
      PGPORT: String(recoveryPort),
    });
    assert.equal(missingReady.statusCode, 503);

    const repairScript = resolve(
      import.meta.dirname,
      "../../../packages/database/scripts/repair-local.sql",
    );
    const repairSql = await readFile(repairScript, "utf8");
    const repair = (workerPassword) =>
      spawnSync(
        "docker",
        [
          ...composeArgs,
          "exec",
          "-T",
          "-e",
          "ORDELAN_LOCAL_DB_APP_PASSWORD",
          "-e",
          "ORDELAN_LOCAL_DB_MIGRATOR_PASSWORD",
          "-e",
          "ORDELAN_LOCAL_DB_RUNTIME_PASSWORD",
          "-e",
          "ORDELAN_LOCAL_DB_WORKER_PASSWORD",
          "db",
          "psql",
          "-X",
          "-v",
          "ON_ERROR_STOP=1",
          "-U",
          "ordelan_bootstrap",
          "-d",
          "ordelan_local",
        ],
        {
          cwd: repositoryRoot,
          encoding: "utf8",
          env: {
            ...composeEnvironment,
            ORDELAN_LOCAL_DB_WORKER_PASSWORD: workerPassword ?? "",
          },
          input: repairSql,
          timeout: 30000,
        },
      );
    if (workerPassword) {
      const reusedPassword = repair(
        composeEnvironment.ORDELAN_LOCAL_DB_APP_PASSWORD,
      );
      assert.equal(reusedPassword.status, 3);
      assert.match(
        reusedPassword.stderr,
        /Use a separate local worker password/,
      );
      assert.equal(
        (
          await bootstrap.query(
            "SELECT 1 FROM pg_roles WHERE rolname = 'ordelan_worker'",
          )
        ).rowCount,
        0,
      );
    }
    for (let run = 0; run < 2; run += 1) {
      const result = repair(workerPassword);
      assert.equal(
        result.status,
        0,
        `Local repair run ${run + 1} failed: ${result.stderr || result.error?.message}`,
      );
      await assertMigrationJournal(bootstrap, initialEntries);
      if (workerPassword) {
        const worker = localWorkerClient(recoveryPort, workerPassword);
        await worker.connect();
        try {
          await checkWorkerLogin(worker);
        } finally {
          await worker.end();
        }
      }
    }
    if (workerPassword) {
      await bootstrap.query("GRANT USAGE ON SCHEMA ordelan TO ordelan_worker");
      try {
        const drifted = repair(workerPassword);
        assert.equal(drifted.status, 3);
        assert.match(
          drifted.stderr,
          /Existing ordelan_worker is not a connection-only role/,
        );
      } finally {
        await bootstrap.query(
          "REVOKE USAGE ON SCHEMA ordelan FROM ordelan_worker",
        );
      }
    } else {
      assert.equal(
        (
          await bootstrap.query(
            "SELECT 1 FROM pg_roles WHERE rolname = 'ordelan_worker'",
          )
        ).rowCount,
        0,
      );
    }
    await assertMigrationJournal(bootstrap, initialEntries);

    const recovered = await bootstrap.query(`
      SELECT id, label FROM ordelan.t02_recovery_fixture
      WHERE id = 'gbm-t02-recovery-fixture'
    `);
    assert.deepEqual(recovered.rows, [
      {
        id: "gbm-t02-recovery-fixture",
        label: "synthetic retained row",
      },
    ]);
    const journalOwner = await bootstrap.query(`
      SELECT tableowner FROM pg_tables
      WHERE schemaname = 'ordelan_meta' AND tablename = 'migration_journal'
    `);
    assert.deepEqual(journalOwner.rows, [{ tableowner: "ordelan_migrator" }]);
    const extensions = await bootstrap.query(
      "SELECT extname FROM pg_extension WHERE extname IN ('btree_gist', 'postgis') ORDER BY extname",
    );
    assert.deepEqual(
      extensions.rows.map(({ extname }) => extname),
      ["btree_gist", "postgis"],
    );
    const runtimeTemp = await bootstrap.query(
      "SELECT has_database_privilege('ordelan_runtime', current_database(), 'TEMP') AS runtime_temp",
    );
    assert.equal(runtimeTemp.rows[0].runtime_temp, false);

    const runtimeUrl = new URL(process.env.DATABASE_URL);
    runtimeUrl.port = String(recoveryPort);
    const runtime = new Client({
      connectionString: runtimeUrl.href,
      connectionTimeoutMillis: 1000,
    });
    await runtime.connect();
    try {
      await assert.rejects(
        runtime.query(
          "CREATE TEMP TABLE recovered_temp_forbidden (id integer)",
        ),
        { code: "42501" },
      );
    } finally {
      await runtime.end();
    }
    const migrator = new Client({
      connectionString: recoveryMigrationUrl.href,
      connectionTimeoutMillis: 1000,
    });
    await migrator.connect();
    try {
      const identity = await migrator.query(
        "SELECT session_user AS role, has_database_privilege(current_user, current_database(), 'CREATE') AS can_create",
      );
      assert.deepEqual(identity.rows, [
        { role: "ordelan_migrator", can_create: true },
      ]);
    } finally {
      await migrator.end();
    }

    let health = "starting";
    for (let attempt = 0; attempt < 20 && health !== "healthy"; attempt += 1) {
      const container = spawnSync(
        "docker",
        [...composeArgs, "ps", "-q", "db"],
        { cwd: repositoryRoot, env: composeEnvironment, encoding: "utf8" },
      );
      assert.equal(container.status, 0, container.stderr);
      const inspected = spawnSync(
        "docker",
        [
          "inspect",
          "--format",
          "{{.State.Health.Status}}",
          container.stdout.trim(),
        ],
        { encoding: "utf8" },
      );
      assert.equal(inspected.status, 0, inspected.stderr);
      health = inspected.stdout.trim();
      if (health !== "healthy") await delay(1000);
    }
    assert.equal(health, "healthy");
    const fullMigration = join(databasePackage, "src/migrate.mjs");
    const preOutboxEntries = journalEntries.slice(0, 2);
    await runBaselineMigration(migrationEnv, preOutboxEntries);
    await assertMigrationJournal(bootstrap, preOutboxEntries);
    const beforeOutbox = await bootstrap.query(
      "SELECT to_regclass('ordelan.outbox_events') AS outbox",
    );
    assert.deepEqual(beforeOutbox.rows, [{ outbox: null }]);

    const preReceiptEntries = journalEntries.slice(0, 3);
    await runBaselineMigration(migrationEnv, preReceiptEntries);
    await assertMigrationJournal(bootstrap, preReceiptEntries);
    const beforeReceipt = await bootstrap.query(
      "SELECT to_regclass('ordelan.consumed_events') AS receipts",
    );
    assert.deepEqual(beforeReceipt.rows, [{ receipts: null }]);

    const upgradedMigrator = new Client({
      connectionString: recoveryMigrationUrl.href,
    });
    await upgradedMigrator.connect();
    try {
      const userId = randomUUID();
      const retainedEventId = randomUUID();
      await upgradedMigrator.query(
        `INSERT INTO ordelan.outbox_events (event_id, aggregate_id, sequence, payload)
         VALUES ($1, $2, 1, '{"type":"fixture.retained","version":1,"data":{}}')`,
        [retainedEventId, userId],
      );
      await upgradedMigrator.query(
        "INSERT INTO ordelan.users (id, status) VALUES ($1, 'active')",
        [userId],
      );
      for (let run = 0; run < 2; run += 1) {
        runMigration(fullMigration, migrationEnv);
        await assertMigrationJournal(bootstrap, journalEntries);
      }
      const outbox = await upgradedMigrator.query(
        "SELECT event_id FROM ordelan.outbox_events",
      );
      assert.deepEqual(outbox.rows, [{ event_id: retainedEventId }]);
      const receipts = await upgradedMigrator.query(
        "SELECT event_id FROM ordelan.consumed_events",
      );
      assert.deepEqual(receipts.rows, []);
      assert.deepEqual(
        (
          await upgradedMigrator.query(
            "SELECT id, status FROM ordelan.users WHERE id = $1",
            [userId],
          )
        ).rows,
        [{ id: userId, status: "active" }],
      );
      assert.deepEqual(
        (
          await bootstrap.query(
            "SELECT id, label FROM ordelan.t02_recovery_fixture",
          )
        ).rows,
        recovered.rows,
      );
    } finally {
      await upgradedMigrator.end();
    }

    const ready = await requestReadiness({ PGPORT: String(recoveryPort) });
    assert.equal(ready.statusCode, 200);
    assert.deepEqual(ready.json(), { status: "ok" });
    if (workerPassword) {
      t.diagnostic("Worker opt-in: verified both retained-volume repairs");
    }
  } finally {
    try {
      if (bootstrapConnected) await bootstrap.end();
    } finally {
      const cleanup = spawnSync("docker", [...composeArgs, "down", "-v"], {
        cwd: repositoryRoot,
        encoding: "utf8",
        env: composeEnvironment,
        timeout: 120000,
      });
      assert.equal(cleanup.status, 0, cleanup.stderr || cleanup.error?.message);
    }
  }
});

test("migration runner rejects non-loopback URLs before connecting", () => {
  const repositoryRoot = resolve(import.meta.dirname, "../../..");
  const migrationScript = resolve(
    repositoryRoot,
    "packages/database/src/migrate.mjs",
  );
  const result = spawnSync(process.execPath, [migrationScript], {
    cwd: repositoryRoot,
    encoding: "utf8",
    timeout: 5000,
    env: {
      ...process.env,
      DATABASE_MIGRATION_URL:
        "postgresql://ordelan_migrator:synthetic@192.0.2.10:5432/ordelan_local",
    },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /must target localhost or a loopback IP/);
  assert.doesNotMatch(result.stderr, /ECONNREFUSED|ETIMEDOUT|connect timeout/i);
});

test("probe login is denied on unused default databases", async (t) => {
  for (const database of ["postgres", "template1"]) {
    await t.test(database, async () => {
      const db = new Client({ database, connectionTimeoutMillis: 1000 });
      try {
        await assert.rejects(db.connect(), { code: "42501" });
      } finally {
        await db.end();
      }
    });
  }
});

test("readiness rejects authenticated connections using the wrong identity", async (t) => {
  const bootstrapPassword = process.env.ORDELAN_LOCAL_DB_ADMIN_PASSWORD;
  assert.ok(bootstrapPassword, "Set the local Compose bootstrap password");

  await t.test("bootstrap login against the local database", async () => {
    await assertConnectionRejected({
      PGUSER: "ordelan_bootstrap",
      PGPASSWORD: bootstrapPassword,
    });
  });

  await t.test("probe login against a different database", async () => {
    const bootstrap = new Client({
      user: "ordelan_bootstrap",
      password: bootstrapPassword,
      connectionTimeoutMillis: 1000,
    });
    await bootstrap.connect();

    try {
      await bootstrap.query("CREATE DATABASE ordelan_readiness_fixture");
      try {
        await bootstrap.query(
          "REVOKE CONNECT ON DATABASE ordelan_readiness_fixture FROM PUBLIC",
        );
        await bootstrap.query(
          "GRANT CONNECT ON DATABASE ordelan_readiness_fixture TO ordelan_probe",
        );
        await assertConnectionRejected({
          PGDATABASE: "ordelan_readiness_fixture",
        });
      } finally {
        await bootstrap.query("DROP DATABASE ordelan_readiness_fixture");
      }
    } finally {
      await bootstrap.end();
    }
  });
});

async function assertConnectionRejected(connection) {
  const previousEnv = process.env;
  process.env = { ...previousEnv, ...connection };
  try {
    const db = new Client({ connectionTimeoutMillis: 1000 });
    await db.connect();
    try {
      const identity = await db.query(
        "SELECT current_database() AS database, session_user AS role",
      );
      assert.deepEqual(identity.rows, [
        { database: process.env.PGDATABASE, role: process.env.PGUSER },
      ]);
    } finally {
      await db.end();
    }

    const ready = await requestReadiness();
    assert.equal(ready.statusCode, 503);
    const { error } = ready.json();
    assert.match(error.requestId, /.+/);
    assert.deepEqual(error, {
      code: "SERVICE_UNAVAILABLE",
      message: "Service is unavailable",
      requestId: error.requestId,
    });
    const errorSchema =
      healthContract.paths["/health/ready"].get.responses["503"].content[
        "application/json"
      ].schema.properties.error;
    assert.deepEqual(
      Object.keys(error).sort(),
      [...errorSchema.required].sort(),
    );
    assert.equal(error.code, errorSchema.properties.code.enum[0]);
    assert.equal(error.message, errorSchema.properties.message.enum[0]);
  } finally {
    process.env = previousEnv;
  }
}

async function requestReadiness(environment = {}) {
  const previousEnv = process.env;
  process.env = { ...previousEnv, ...environment };
  let app;
  try {
    const adapter = new FastifyAdapter();
    app = await NestFactory.create(AppModule, adapter, { logger: false });
    await app.init();
    return await adapter
      .getInstance()
      .inject({ method: "GET", url: "/health/ready" });
  } finally {
    try {
      if (app) await app.close();
    } finally {
      process.env = previousEnv;
    }
  }
}

async function availableLocalPort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  return address.port;
}
