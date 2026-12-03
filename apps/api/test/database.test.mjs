import assert from "node:assert/strict";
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

  const adapter = new FastifyAdapter();
  const app = await NestFactory.create(AppModule, adapter, { logger: false });

  try {
    await app.init();
    const ready = await adapter
      .getInstance()
      .inject({ method: "GET", url: "/health/ready" });
    assert.equal(ready.statusCode, 200);
    assert.deepEqual(ready.json(), { status: "ok" });
  } finally {
    await app.close();
  }
});
