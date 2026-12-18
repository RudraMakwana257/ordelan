import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import process from "node:process";
import test from "node:test";
import { URL } from "node:url";
import { Pool } from "pg";
import { PostgresIsolatedDispatch } from "../dist/booking/postgres-isolated-dispatch.js";

test("a real PostgreSQL abort cannot return a synthetic dispatch receipt", async (t) => {
  assert.equal(process.env.ORDELAN_RUN_DISPOSABLE_DISPATCH, "yes");
  const runtime = new URL(process.env.DATABASE_URL);
  assert.equal(runtime.protocol, "postgresql:");
  assert.equal(runtime.hostname, "127.0.0.1");
  assert.equal(runtime.username, "ordelan_runtime");
  assert.equal(runtime.pathname, "/ordelan_local");
  assert.ok(
    runtime.port && runtime.password && !runtime.search && !runtime.hash,
  );

  // The preceding dispatch integration test provisions the disposable schema.
  const pool = new Pool({
    connectionString: runtime.href,
    connectionTimeoutMillis: 2000,
    statement_timeout: 8000,
    max: 1,
  });
  t.after(() => pool.end());
  const dispatch = new PostgresIsolatedDispatch(pool, randomUUID());

  await assert.rejects(
    dispatch.transaction(async (tx) => {
      await assert.rejects(
        tx.claimOffer({
          actorId: randomUUID(),
          key: "missing-fixture-actor",
          hash: "0".repeat(64),
        }),
        { code: "23503" },
      );
      // A normal callback return cannot commit a failed SQL transaction.
      return { status: "OPEN" };
    }),
    { code: "SERVICE_UNAVAILABLE" },
  );

  const now = await dispatch.transaction((tx) => tx.now());
  assert.ok(now instanceof Date && Number.isFinite(now.getTime()));
});
