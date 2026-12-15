import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { AppModule, DatabaseProbe } from "../dist/app.js";
import { parseLocalMigrationUrl } from "../../../packages/database/src/local-url.mjs";

const specification = JSON.parse(
  await readFile(
    resolve(import.meta.dirname, "../../../packages/contracts/openapi.json"),
    "utf8",
  ),
);

test("migration URL policy accepts the documented form and rejects host overrides without connecting", () => {
  const documented =
    "postgresql://ordelan_migrator:synthetic@127.0.0.1:55432/ordelan_local";
  assert.equal(parseLocalMigrationUrl(documented).href, documented);
  assert.throws(
    () =>
      parseLocalMigrationUrl(
        "postgresql://ordelan_migrator:synthetic@127.0.0.1:55432/ordelan_local?host=192.0.2.10",
      ),
    /must not include connection-query options/,
  );
});

test("generated health contract matches the live API routes and success payloads", async () => {
  assert.deepEqual(Object.keys(specification.paths).sort(), [
    "/health/live",
    "/health/ready",
  ]);
  assert.ok(specification.paths["/health/ready"].get.responses["503"]);
  const adapter = new FastifyAdapter();
  const app = await NestFactory.create(AppModule, adapter, { logger: false });
  try {
    app.get(DatabaseProbe).check = async () => {
      throw new Error("synthetic readiness failure");
    };
    await app.init();
    const live = await adapter
      .getInstance()
      .inject({ method: "GET", url: "/health/live" });
    const ready = await adapter
      .getInstance()
      .inject({ method: "GET", url: "/health/ready" });
    const stagingRoute = await adapter.getInstance().inject({
      method: "POST",
      url: "/v1/quotes",
      payload: {},
    });
    assert.equal(stagingRoute.statusCode, 404);
    assert.equal(live.statusCode, 200);
    assert.deepEqual(live.json(), { status: "ok" });
    assert.equal(ready.statusCode, 503);
    const readyError = ready.json().error;
    const errorSchema =
      specification.paths["/health/ready"].get.responses["503"].content[
        "application/json"
      ].schema.properties.error;
    assert.deepEqual(
      Object.keys(readyError).sort(),
      [...errorSchema.required].sort(),
    );
    assert.equal(readyError.code, errorSchema.properties.code.enum[0]);
    assert.equal(readyError.message, errorSchema.properties.message.enum[0]);
  } finally {
    await app.close();
  }
});
