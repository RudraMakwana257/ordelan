import assert from "node:assert/strict";
import { createServer } from "node:net";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import process from "node:process";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { resolve } from "node:path";
import { URL } from "node:url";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Client } from "pg";
import { AppModule } from "../dist/app.js";

const healthContract = JSON.parse(
  await readFile(
    resolve(import.meta.dirname, "../../../packages/contracts/openapi.json"),
    "utf8",
  ),
);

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

test("local migration and runtime roles have isolated privileges", async () => {
  const adminPassword = process.env.ORDELAN_LOCAL_DB_ADMIN_PASSWORD;
  const runtimeUrl = process.env.DATABASE_URL;
  assert.ok(adminPassword, "Set ORDELAN_LOCAL_DB_ADMIN_PASSWORD");
  assert.ok(runtimeUrl, "Set DATABASE_URL for ordelan_runtime");
  const migratorUrl = process.env.DATABASE_MIGRATION_URL;
  assert.ok(migratorUrl, "Set DATABASE_MIGRATION_URL for ordelan_migrator");
  const probePassword = process.env.ORDELAN_LOCAL_DB_APP_PASSWORD;
  assert.ok(probePassword, "Set ORDELAN_LOCAL_DB_APP_PASSWORD");
  const admin = new Client({
    host: process.env.PGHOST,
    port: Number(process.env.PGPORT ?? 5432),
    database: "ordelan_local",
    user: "ordelan_bootstrap",
    password: adminPassword,
  });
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
      SELECT tableowner, (SELECT count(*) FROM ordelan_meta.migration_journal) AS migration_count FROM pg_tables
      WHERE schemaname = 'ordelan_meta' AND tablename = 'migration_journal'
    `);
    assert.deepEqual(journal.rows, [
      { tableowner: "ordelan_migrator", migration_count: "1" },
    ]);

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

test("isolated retained-volume repair restores missing roles and extensions without losing data", async () => {
  const bootstrapPassword = process.env.ORDELAN_LOCAL_DB_ADMIN_PASSWORD;
  assert.ok(bootstrapPassword, "Set ORDELAN_LOCAL_DB_ADMIN_PASSWORD");
  const repositoryRoot = resolve(import.meta.dirname, "../../..");
  const projectName = `ordelan-recovery-${process.pid}-${Date.now()}`;
  const recoveryPort = await availableLocalPort();
  const composeEnvironment = {
    ...process.env,
    ORDELAN_LOCAL_DB_HOST_PORT: String(recoveryPort),
  };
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
        env: composeEnvironment,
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
    const initialMigration = spawnSync(
      process.execPath,
      [resolve(repositoryRoot, "packages/database/src/migrate.mjs")],
      {
        cwd: repositoryRoot,
        encoding: "utf8",
        env: {
          ...composeEnvironment,
          DATABASE_MIGRATION_URL: recoveryMigrationUrl.href,
        },
        timeout: 15000,
      },
    );
    assert.equal(
      initialMigration.status,
      0,
      initialMigration.stderr || initialMigration.error?.message,
    );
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
    for (let run = 0; run < 2; run += 1) {
      const repair = spawnSync(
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
          env: composeEnvironment,
          input: await readFile(repairScript, "utf8"),
          timeout: 30000,
        },
      );
      assert.equal(
        repair.status,
        0,
        `Local repair run ${run + 1} failed: ${repair.stderr || repair.error?.message}`,
      );
    }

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
    const ready = await requestReadiness({ PGPORT: String(recoveryPort) });
    assert.equal(ready.statusCode, 200);
    assert.deepEqual(ready.json(), { status: "ok" });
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
