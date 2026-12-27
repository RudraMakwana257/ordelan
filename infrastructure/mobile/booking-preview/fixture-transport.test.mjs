import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { observeFixtureTransport } from "./fixture-transport.mjs";

test("fixture transport reports fixed error categories instead of raw error details", () => {
  const server = new EventEmitter();
  const summary = observeFixtureTransport(server);
  assert.equal(
    summary(),
    "fixture-transport: tcp=0 tls=0 certificate-alert=0 other-tls-error=0\n" +
      "fixture-tls-other: reset=0 timeout=0 unclassified=0\n" +
      "fixture-http-transport: tls-with-http=0 requests=0",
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
      "fixture-http-transport: tls-with-http=0 requests=0",
  );
});

test("fixture transport counts one HTTP connection even when it carries multiple requests", () => {
  const server = new EventEmitter();
  const summary = observeFixtureTransport(server);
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
      "fixture-http-transport: tls-with-http=2 requests=3",
  );
});
