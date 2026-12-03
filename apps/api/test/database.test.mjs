import assert from "node:assert/strict";
import process from "node:process";
import test from "node:test";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { Client } from "pg";
import { AppModule } from "../dist/app.js";

test("local PostgreSQL supports both extensions and the API is ready", async () => {
  const db = new Client({ connectionTimeoutMillis: 1000 });
  await db.connect();

  try {
    const version = await db.query("SHOW server_version_num");
    assert.match(version.rows[0].server_version_num, /^17[0-9]{4}$/);
    const extensions = await db.query(
      "SELECT extname FROM pg_extension WHERE extname IN ('btree_gist', 'postgis') ORDER BY extname",
    );
    assert.deepEqual(extensions.rows, [
      { extname: "btree_gist" },
      { extname: "postgis" },
    ]);
  } finally {
    await db.end();
  }

  const ready = await requestReadiness();
  assert.equal(ready.statusCode, 200);
  assert.deepEqual(ready.json(), { status: "ok" });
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
    await assertConnectionRejected({ PGDATABASE: "postgres" });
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
  } finally {
    process.env = previousEnv;
  }
}

async function requestReadiness() {
  const adapter = new FastifyAdapter();
  const app = await NestFactory.create(AppModule, adapter, { logger: false });

  try {
    await app.init();
    return await adapter
      .getInstance()
      .inject({ method: "GET", url: "/health/ready" });
  } finally {
    await app.close();
  }
}
