import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import test from "node:test";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { AppModule, DatabaseProbe } from "../dist/app.js";
import { StagingBookingModule } from "../dist/booking/staging-booking.module.js";
import { parseLocalMigrationUrl } from "../../../packages/database/src/local-url.mjs";

const specification = JSON.parse(
  await readFile(
    resolve(import.meta.dirname, "../../../packages/contracts/openapi.json"),
    "utf8",
  ),
);

test("OpenAPI check rejects unexpected or repeated arguments", () => {
  const script = resolve(import.meta.dirname, "../scripts/openapi.mjs");
  for (const argument of ["--chek", "--check"]) {
    const result = spawnSync(process.execPath, [script, "--check", argument], {
      encoding: "utf8",
      timeout: 10_000,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1, result.stderr);
    assert.match(
      result.stderr,
      /Usage: node scripts\/openapi\.mjs \[--check\]/,
    );
  }
});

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
    for (const [method, url] of [
      ["GET", "/v1/admin/bookings/pending"],
      [
        "POST",
        "/v1/admin/bookings/11111111-1111-1111-1111-111111111111/offers",
      ],
      ["GET", "/v1/partners/me/offers"],
      ["GET", "/v1/partners/me/jobs"],
      ...[
        "en-route",
        "arrive",
        "start",
        "submit-completion",
        "confirm-completion",
      ].map((action) => [
        "POST",
        `/v1/bookings/11111111-1111-1111-1111-111111111111/${action}`,
      ]),
      ["POST", "/v1/offers/11111111-1111-1111-1111-111111111111/accept"],
    ]) {
      const unregistered = await adapter.getInstance().inject({ method, url });
      assert.equal(unregistered.statusCode, 404);
    }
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

test("staging POST transport rejections match the generated envelope and do not invoke commands", async () => {
  const staging = JSON.parse(
    await readFile(
      resolve(
        import.meta.dirname,
        "../../../packages/contracts/openapi.staging-booking.json",
      ),
      "utf8",
    ),
  );
  let calls = 0;
  const unexpected = () => {
    calls += 1;
    throw new Error(
      "A parser rejection must not invoke identity or business code",
    );
  };
  class ParserFixture {}
  Module({
    imports: [
      StagingBookingModule.register(
        {
          supabaseUrl: "https://parser-fixture.invalid",
          trustedState: { lookup: unexpected },
          fetchJwks: unexpected,
        },
        { quote: unexpected, request: unexpected, read: unexpected },
      ),
    ],
  })(ParserFixture);
  const adapter = new FastifyAdapter({ bodyLimit: 128 });
  const app = await NestFactory.create(ParserFixture, adapter, {
    logger: false,
  });
  try {
    await app.init();
    for (const url of ["/v1/quotes", "/v1/bookings"]) {
      for (const [status, type, payload] of [
        [400, "application/json", "{not-json"],
        [413, "application/json", JSON.stringify("x".repeat(200))],
        [415, "application/x-ordelan-unknown", "{}"],
      ]) {
        const response = await adapter.getInstance().inject({
          method: "POST",
          url,
          payload,
          headers: { "content-type": type },
        });
        assert.equal(response.statusCode, status, response.body);
        const schema =
          staging.paths[url].post.responses[String(status)].content[
            "application/json"
          ].schema;
        const { error } = response.json();
        assert.deepEqual(
          Object.keys(error).sort(),
          [...schema.properties.error.required].sort(),
        );
        assert.ok(
          schema.properties.error.properties.code.enum.includes(error.code),
        );
        assert.equal(error.code, "INVALID_REQUEST");
        assert.ok(error.message.length > 0);
        assert.ok(error.requestId.length > 0);
      }
    }
    assert.equal(calls, 0);
  } finally {
    await app.close();
  }
});
