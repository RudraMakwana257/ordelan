import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { observeFixtureTransport } from "./fixture-transport.mjs";

test("fixture transport reports fixed error categories instead of raw error details", () => {
  const server = new EventEmitter();
  const summary = observeFixtureTransport(server, null);
  assert.equal(
    summary(),
    "fixture-transport: tcp=0 tls=0 certificate-alert=0 other-tls-error=0\n" +
      "fixture-tls-other: reset=0 timeout=0 unclassified=0\n" +
      "fixture-http-transport: tls-with-http=0 requests=0\n" +
      "fixture-http-arrivals: quote=0 booking-request=0 customer-read=0 founder-queue=0 founder-offer=0 partner-inbox=0 partner-accept=0 partner-jobs=0 partner-progress=0 customer-confirm=0 other=0",
  );

  server.emit("connection");
  server.emit("connection");
  server.emit("secureConnection", {});
  for (const code of [
    "ERR_SSL_SSLV3_ALERT_CERTIFICATE_UNKNOWN",
    "ECONNRESET",
    "ERR_TLS_HANDSHAKE_TIMEOUT",
    "ETIMEDOUT",
    "synthetic-unrecognized-code",
    undefined,
  ]) {
    server.emit("tlsClientError", {
      code,
      message: "synthetic log detail that must stay private",
    });
  }
  assert.equal(
    summary(),
    "fixture-transport: tcp=2 tls=1 certificate-alert=1 other-tls-error=5\n" +
      "fixture-tls-other: reset=1 timeout=2 unclassified=2\n" +
      "fixture-http-transport: tls-with-http=0 requests=0\n" +
      "fixture-http-arrivals: quote=0 booking-request=0 customer-read=0 founder-queue=0 founder-offer=0 partner-inbox=0 partner-accept=0 partner-jobs=0 partner-progress=0 customer-confirm=0 other=0",
  );
});

test("fixture transport counts one HTTP connection even when it carries multiple requests", () => {
  const server = new EventEmitter();
  const summary = observeFixtureTransport(server, null);
  const socket = {};
  const second = {};
  server.emit("secureConnection", socket);
  server.emit("secureConnection", second);
  server.emit("secureConnection", {});
  server.emit("request", { socket, url: "/synthetic-private-path" });
  server.emit("request", { socket, url: "/another-synthetic-path" });
  server.emit("request", { socket: second });

  assert.equal(
    summary(),
    "fixture-transport: tcp=0 tls=3 certificate-alert=0 other-tls-error=0\n" +
      "fixture-tls-other: reset=0 timeout=0 unclassified=0\n" +
      "fixture-http-transport: tls-with-http=2 requests=3\n" +
      "fixture-http-arrivals: quote=0 booking-request=0 customer-read=0 founder-queue=0 founder-offer=0 partner-inbox=0 partner-accept=0 partner-jobs=0 partner-progress=0 customer-confirm=0 other=3",
  );
});

test("the workflow summary appends only the fixed transport counters", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ordelan-transport-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const summaryPath = join(directory, "summary");
  await writeFile(summaryPath, "Existing summary\n");
  const server = new EventEmitter();
  const summary = observeFixtureTransport(server, summaryPath);
  const socket = {};
  server.emit("secureConnection", socket);
  server.emit("request", { socket, url: "/synthetic-private-path" });

  const counters = summary();
  assert.match(
    counters,
    /fixture-http-transport: tls-with-http=1 requests=1\n/,
  );
  assert.match(counters, /fixture-http-arrivals: .* other=1$/);
  assert.equal(
    await readFile(summaryPath, "utf8"),
    "Existing summary\n\n### Fixture transport\n\n" +
      "```text\n" +
      counters +
      "\nfixture-http-outcomes: other 1xx=0 2xx=0 3xx=0 4xx=0 5xx=0 closed-before-finish=0 unfinished=1\n" +
      "```\n",
  );
  assert.doesNotMatch(counters, /synthetic-private-path/);
});

test("HTTP arrivals distinguish synthetic flow stages without disclosing request material", () => {
  const server = new EventEmitter();
  const summary = observeFixtureTransport(server, null);
  const socket = {};
  const bookingId = "12345678-1234-1234-1234-123456789abc";
  const offerId = "87654321-4321-4321-4321-cba987654321";
  server.emit("secureConnection", socket);
  const routes = [
    ["POST", "/v1/quotes"],
    ["POST", "/v1/bookings"],
    ["POST", "/v1/bookings"],
    ["GET", `/v1/bookings/${bookingId}`],
    ["GET", "/v1/admin/bookings/pending"],
    ["POST", `/v1/admin/bookings/${bookingId}/offers`],
    ["GET", "/v1/partners/me/offers"],
    ["GET", "/v1/partners/me/offers"],
    ["POST", `/v1/offers/${offerId}/accept`],
    ["GET", "/v1/partners/me/jobs"],
    ...["en-route", "arrive", "start", "submit-completion"].map((stage) => [
      "POST",
      `/v1/bookings/${bookingId}/${stage}`,
    ]),
    ["POST", `/v1/bookings/${bookingId}/confirm-completion`],
    ["GET", "/v1/partners/me/offers?private=synthetic-secret"],
    ["POST", "/v1/partners/me/offers"],
    ["GET", "/v1/bookings/invalid-id"],
  ];
  for (const [method, url] of routes) {
    server.emit("request", {
      socket,
      method,
      url,
      headers: { authorization: "synthetic-secret" },
    });
  }
  const counters = summary();
  assert.match(
    counters,
    /fixture-http-transport: tls-with-http=1 requests=18(?:\n|$)/,
  );
  assert.match(
    counters,
    /fixture-http-arrivals: quote=1 booking-request=2 customer-read=1 founder-queue=1 founder-offer=1 partner-inbox=2 partner-accept=1 partner-jobs=1 partner-progress=4 customer-confirm=1 other=3$/,
  );
  for (const secret of [bookingId, offerId, "synthetic-secret", "/v1/"]) {
    assert.ok(!counters.includes(secret));
  }
});

test("the workflow summary distinguishes fixture replies from unfinished requests", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ordelan-transport-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const summaryPath = join(directory, "summary");
  const server = new EventEmitter();
  const summarize = observeFixtureTransport(server, summaryPath);
  const socket = {};
  for (const outcome of [200, 403, 503, "closed", "pending"]) {
    const response = new EventEmitter();
    response.statusCode = typeof outcome === "number" ? outcome : 200;
    response.writableFinished = false;
    server.emit(
      "request",
      {
        socket,
        method: "GET",
        url: "/v1/partners/me/offers",
        headers: { authorization: "synthetic-secret" },
      },
      response,
    );
    if (typeof outcome === "number") {
      response.writableFinished = true;
      response.emit("finish");
    }
    if (outcome !== "pending") response.emit("close");
  }

  summarize();
  const report = await readFile(summaryPath, "utf8");
  assert.match(
    report,
    /^fixture-http-outcomes: partner-inbox 1xx=0 2xx=1 3xx=0 4xx=1 5xx=1 closed-before-finish=1 unfinished=1$/m,
  );
  assert.doesNotMatch(report, /synthetic-secret|\/v1\//);
});
