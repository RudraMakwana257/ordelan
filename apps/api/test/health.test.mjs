import assert from "node:assert/strict";
import console from "node:console";
import test from "node:test";
import { NestFactory } from "@nestjs/core";
import { AppModule, DatabaseProbe, createApiAdapter } from "../dist/app.js";

test("HTTP completion logs use server IDs, route templates and safe fields", async (t) => {
  const logError = t.mock.method(console, "error", () => {});
  const logInfo = t.mock.method(console, "info", () => {});
  const adapter = createApiAdapter();
  const app = await NestFactory.create(AppModule, adapter, { logger: false });

  try {
    const probe = app.get(DatabaseProbe);
    probe.check = async () => {};
    const server = adapter.getInstance();
    server.get("/synthetic/:recordId", () => ({ status: "ok" }));
    await app.init();
    const live = await server.inject({ method: "GET", url: "/health/live" });
    const ready = await server.inject({ method: "GET", url: "/health/ready" });
    assert.equal(live.statusCode, 200);
    assert.equal(live.headers["cache-control"], "no-store");
    assert.deepEqual(live.json(), { status: "ok" });
    assert.equal(ready.statusCode, 200);
    assert.equal(ready.headers["cache-control"], "no-store");
    assert.deepEqual(ready.json(), { status: "ok" });
    assert.equal(logError.mock.callCount(), 0);

    probe.check = async () => {
      throw new Error("private database diagnostic");
    };
    const failed = await server.inject({
      method: "GET",
      url: "/health/ready?private=synthetic-query",
      headers: {
        authorization: "Bearer synthetic-credential",
        "request-id": "untrusted-request-id",
        "x-request-id": "untrusted-forwarded-request-id",
      },
    });
    assert.equal(failed.statusCode, 503);
    assert.equal(failed.headers["cache-control"], "no-store");
    const { requestId } = failed.json().error;
    assert.match(
      requestId,
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    assert.deepEqual(failed.json(), {
      error: {
        code: "SERVICE_UNAVAILABLE",
        message: "Service is unavailable",
        requestId,
      },
    });
    assert.deepEqual(
      logError.mock.calls.map(({ arguments: args }) => args),
      [[JSON.stringify({ event: "database_readiness_failed", requestId })]],
    );

    const matched = await server.inject({
      method: "GET",
      url: "/synthetic/private-record-id?private=synthetic-query",
    });
    assert.equal(matched.statusCode, 200);
    assert.equal(matched.headers["cache-control"], undefined);

    const missing = await server.inject({
      method: "POST",
      url: "/synthetic-private-path?private=synthetic-query",
      headers: { cookie: "session=synthetic-cookie" },
      payload: { private: "synthetic-body" },
    });
    assert.equal(missing.statusCode, 404);

    const records = logInfo.mock.calls.map(({ arguments: args }) => {
      assert.equal(args.length, 1);
      return JSON.parse(args[0]);
    });
    assert.equal(new Set(records.map((record) => record.requestId)).size, 5);
    assert.deepEqual(
      records.map(({ requestId, durationMs, ...fields }) => {
        assert.match(
          requestId,
          /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
        );
        assert.ok(Number.isFinite(durationMs) && durationMs >= 0);
        return fields;
      }),
      [
        {
          event: "http_request_completed",
          method: "GET",
          route: "/health/live",
          statusCode: 200,
        },
        {
          event: "http_request_completed",
          method: "GET",
          route: "/health/ready",
          statusCode: 200,
        },
        {
          event: "http_request_completed",
          method: "GET",
          route: "/health/ready",
          statusCode: 503,
        },
        {
          event: "http_request_completed",
          method: "GET",
          route: "/synthetic/:recordId",
          statusCode: 200,
        },
        {
          event: "http_request_completed",
          method: "POST",
          route: null,
          statusCode: 404,
        },
      ],
    );
    assert.equal(records[2].requestId, requestId);
  } finally {
    await app.close();
  }
});

test("idle pool errors log only the stable event", async (t) => {
  const logError = t.mock.method(console, "error", () => {});
  const probe = new DatabaseProbe();

  try {
    probe.pool.emit("error", new Error("private idle connection diagnostic"));
    assert.deepEqual(
      logError.mock.calls.map(({ arguments: args }) => args),
      [[JSON.stringify({ event: "database_probe_pool_error" })]],
    );
  } finally {
    await probe.onApplicationShutdown();
  }
});

test("overlapping readiness checks share a query and retry after failure", async (t) => {
  const probe = new DatabaseProbe();
  const outage = Promise.withResolvers();
  const recovered = Promise.withResolvers();
  const responses = [
    outage.promise,
    recovered.promise,
    Promise.resolve({ rows: [{ ready: true }] }),
  ];
  const query = t.mock.method(probe.pool, "query", () => responses.shift());

  try {
    const failed = Promise.allSettled([probe.check(), probe.check()]);
    assert.equal(query.mock.callCount(), 1);
    const failure = new Error("Synthetic database outage");
    outage.reject(failure);
    assert.deepEqual(await failed, [
      { status: "rejected", reason: failure },
      { status: "rejected", reason: failure },
    ]);

    const retry = Promise.all([probe.check(), probe.check()]);
    assert.equal(query.mock.callCount(), 2);
    recovered.resolve({ rows: [{ ready: true }] });
    await retry;

    await probe.check();
    assert.equal(query.mock.callCount(), 3);
  } finally {
    await probe.onApplicationShutdown();
  }
});

test("overlapping and later shutdown calls close the probe pool only once", async (t) => {
  const probe = new DatabaseProbe();
  const end = t.mock.method(probe.pool, "end");

  await Promise.all([
    probe.onApplicationShutdown(),
    probe.onApplicationShutdown(),
  ]);
  await probe.onApplicationShutdown();

  assert.equal(end.mock.callCount(), 1);
});
