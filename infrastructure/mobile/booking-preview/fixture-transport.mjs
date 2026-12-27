// Disposable fixture diagnostics use fixed counters, never exception text.
const certificateAlerts = new Set([
  "ERR_SSL_SSLV3_ALERT_BAD_CERTIFICATE",
  "ERR_SSL_SSLV3_ALERT_CERTIFICATE_UNKNOWN",
  "ERR_SSL_TLSV1_ALERT_UNKNOWN_CA",
  "ERR_SSL_SSLV3_ALERT_CERTIFICATE_EXPIRED",
]);

export function observeFixtureTransport(server) {
  let tcp = 0;
  let tls = 0;
  let certificate = 0;
  let reset = 0;
  let timeout = 0;
  let other = 0;
  let tlsWithHttp = 0;
  let requests = 0;
  const awaitingHttp = new WeakSet();
  server.on("connection", () => tcp++);
  server.on("secureConnection", (socket) => {
    tls++;
    awaitingHttp.add(socket);
  });
  server.on("request", ({ socket }) => {
    requests++;
    if (awaitingHttp.delete(socket)) tlsWithHttp++;
  });
  server.on("tlsClientError", (error) => {
    const code = error?.code;
    if (certificateAlerts.has(code)) certificate++;
    else if (code === "ECONNRESET") reset++;
    else if (code === "ERR_TLS_HANDSHAKE_TIMEOUT" || code === "ETIMEDOUT")
      timeout++;
    else other++;
  });
  return () =>
    `fixture-transport: tcp=${tcp} tls=${tls} certificate-alert=${certificate} other-tls-error=${reset + timeout + other}\n` +
    `fixture-tls-other: reset=${reset} timeout=${timeout} unclassified=${other}\n` +
    `fixture-http-transport: tls-with-http=${tlsWithHttp} requests=${requests}`;
}
