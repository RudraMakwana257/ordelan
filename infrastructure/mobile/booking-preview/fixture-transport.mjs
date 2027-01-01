// Disposable fixture diagnostics use fixed counters, never exception text.
import console from "node:console";
import { appendFileSync } from "node:fs";
import process from "node:process";

const certificateAlerts = new Set([
  "ERR_SSL_SSLV3_ALERT_BAD_CERTIFICATE",
  "ERR_SSL_SSLV3_ALERT_CERTIFICATE_UNKNOWN",
  "ERR_SSL_TLSV1_ALERT_UNKNOWN_CA",
  "ERR_SSL_SSLV3_ALERT_CERTIFICATE_EXPIRED",
]);

// Fixed route categories only. Never retain a URL, identifier, header, or body.
const id = "[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}";
const booking = `/v1/bookings/${id}`;
const arrivalRoutes = [
  ["quote", "POST", /^\/v1\/quotes$/],
  ["booking-request", "POST", /^\/v1\/bookings$/],
  ["customer-read", "GET", new RegExp(`^${booking}$`)],
  ["founder-queue", "GET", /^\/v1\/admin\/bookings\/pending$/],
  ["founder-offer", "POST", new RegExp(`^/v1/admin/bookings/${id}/offers$`)],
  ["partner-inbox", "GET", /^\/v1\/partners\/me\/offers$/],
  ["partner-accept", "POST", new RegExp(`^/v1/offers/${id}/accept$`)],
  ["partner-jobs", "GET", /^\/v1\/partners\/me\/jobs$/],
  [
    "partner-progress",
    "POST",
    new RegExp(`^${booking}/(?:en-route|arrive|start|submit-completion)$`),
  ],
  ["customer-confirm", "POST", new RegExp(`^${booking}/confirm-completion$`)],
];

export function observeFixtureTransport(
  server,
  summaryPath = process.env.GITHUB_STEP_SUMMARY,
) {
  let tcp = 0;
  let tls = 0;
  let certificate = 0;
  let reset = 0;
  let timeout = 0;
  let other = 0;
  let tlsWithHttp = 0;
  let requests = 0;
  const awaitingHttp = new WeakSet();
  const arrivals = new Map(arrivalRoutes.map(([category]) => [category, 0]));
  arrivals.set("other", 0);
  const responseCounts = new Map();
  for (const category of arrivals.keys())
    responseCounts.set(category, { classes: [0, 0, 0, 0, 0], closed: 0 });
  server.on("connection", () => tcp++);
  server.on("secureConnection", (socket) => {
    tls++;
    awaitingHttp.add(socket);
  });
  server.on("request", ({ socket, method, url }, response) => {
    requests++;
    if (awaitingHttp.delete(socket)) tlsWithHttp++;
    const category =
      arrivalRoutes.find(
        ([, verb, pattern]) =>
          verb === method && typeof url === "string" && pattern.test(url),
      )?.[0] ?? "other";
    arrivals.set(category, arrivals.get(category) + 1);
    const counts = responseCounts.get(category);
    response?.once("finish", () => {
      const statusClass = Math.trunc(response.statusCode / 100);
      if (statusClass >= 1 && statusClass <= 5)
        counts.classes[statusClass - 1]++;
    });
    response?.once("close", () => {
      if (!response.writableFinished) counts.closed++;
    });
  });
  server.on("tlsClientError", (error) => {
    const code = error?.code;
    if (certificateAlerts.has(code)) certificate++;
    else if (code === "ECONNRESET") reset++;
    else if (code === "ERR_TLS_HANDSHAKE_TIMEOUT" || code === "ETIMEDOUT")
      timeout++;
    else other++;
  });
  return () => {
    const summary =
      `fixture-transport: tcp=${tcp} tls=${tls} certificate-alert=${certificate} other-tls-error=${reset + timeout + other}\n` +
      `fixture-tls-other: reset=${reset} timeout=${timeout} unclassified=${other}\n` +
      `fixture-http-transport: tls-with-http=${tlsWithHttp} requests=${requests}\n` +
      `fixture-http-arrivals: ${Array.from(arrivals, ([category, count]) => `${category}=${count}`).join(" ")}`;
    // The runner forwards only allowlisted, numeric diagnostic lines.
    if (summaryPath) {
      const outcomes = [];
      for (const [category, arrivalsCount] of arrivals) {
        if (arrivalsCount === 0) continue;
        const { classes: counts, closed } = responseCounts.get(category);
        const completed = counts.reduce((total, count) => total + count, 0);
        outcomes.push(
          `fixture-http-outcomes: ${category} 1xx=${counts[0]} 2xx=${counts[1]} 3xx=${counts[2]} 4xx=${counts[3]} 5xx=${counts[4]} closed-before-finish=${closed} unfinished=${arrivalsCount - completed - closed}`,
        );
      }
      const report = [summary, ...outcomes].join("\n");
      try {
        appendFileSync(
          summaryPath,
          `\n### Fixture transport\n\n\`\`\`text\n${report}\n\`\`\`\n`,
        );
      } catch {
        console.warn(
          "Could not write the disposable fixture transport summary.",
        );
      }
    }
    return summary;
  };
}
