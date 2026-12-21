// Integration-only host for a disposable, empty PostgreSQL cluster.
import "reflect-metadata";
import console from "node:console";
import { randomUUID } from "node:crypto";
import { readFile, writeFile, unlink, stat, link } from "node:fs/promises";
import { resolve, join } from "node:path";
import process from "node:process";
import { URL } from "node:url";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { Client, Pool } from "pg";
import { PostgresStagingBooking } from "../dist/booking/postgres-staging-booking.js";
import { StagingBookingModule } from "../dist/booking/staging-booking.module.js";
import { IsolatedBookingDispatchRead } from "../dist/booking/isolated-booking-dispatch-read.js";
import { PostgresIsolatedFounderQueue } from "../dist/booking/isolated-founder-queue.js";
import { IsolatedStagingDispatch } from "../dist/booking/isolated-staging-dispatch.js";
import { PostgresIsolatedExecution } from "../dist/booking/postgres-isolated-execution.js";
import { IsolatedStagingExecution } from "../dist/booking/isolated-staging-execution.js";
import { IsolatedBookingExecutionRead } from "../dist/booking/isolated-booking-execution-read.js";
import { PostgresIsolatedDispatch } from "../dist/booking/postgres-isolated-dispatch.js";
import { createExecutionSessionRefresher } from "../../../infrastructure/mobile/booking-preview/execution-session-refresh.mjs";

function localDatabase(value, role) {
  if (typeof value !== "string")
    throw new Error("Missing disposable database connection");
  const url = new URL(value);
  if (
    url.protocol !== "postgresql:" ||
    url.hostname !== "127.0.0.1" ||
    url.username !== role ||
    !url.password ||
    !url.port ||
    url.pathname !== "/ordelan_local" ||
    url.search ||
    url.hash
  )
    throw new Error("Expected a restricted loopback database connection");
  return url;
}

async function seed(
  connectionString,
  fixture,
  actorIds,
  dispatchSql,
  executionSql,
) {
  const setup = new Client({
    connectionString,
    connectionTimeoutMillis: 2000,
    statement_timeout: 5000,
  });
  await setup.connect();
  try {
    await setup.query("BEGIN");
    await setup.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
      "ordelan:isolated-booking-simulator-host",
    ]);
    const check = await setup.query(`
      SELECT current_database() = 'ordelan_local'
         AND session_user = 'ordelan_migrator' AND current_user = session_user
         AND NOT EXISTS (SELECT 1 FROM ordelan.users)
         AND NOT EXISTS (SELECT 1 FROM ordelan.staging_visit_slots)
         AND NOT EXISTS (SELECT 1 FROM ordelan.staging_admission_guards)
         AND NOT EXISTS (SELECT 1 FROM ordelan.outbox_events) AS clean
    `);
    if (check.rows[0]?.clean !== true)
      throw new Error("The host is restricted to an empty disposable database");
    if (dispatchSql !== null) {
      await setup.query("SET LOCAL ordelan.synthetic_dispatch_fixture = 'on'");
      await setup.query(dispatchSql);
      if (executionSql !== null) await setup.query(executionSql);
    }
    const guard = randomUUID();
    await setup.query(
      "INSERT INTO ordelan.users (id, status) SELECT id, 'active' FROM unnest($1::uuid[]) id",
      [actorIds],
    );
    await setup.query(
      "INSERT INTO ordelan.staging_admission_guards (id, capacity) VALUES ($1, 1)",
      [guard],
    );
    await setup.query(
      `
      INSERT INTO ordelan.staging_visit_slots
        (id, service_id, guard_id, start_at, end_at, confirmation_deadline, price_paise, quote_ttl_seconds)
      SELECT $1, $2, $3, timed.start_at, timed.start_at + make_interval(mins => $6),
        timed.deadline, $7, 300
      FROM (
        SELECT (((now() AT TIME ZONE $4)::date + 1) + $5::time) AT TIME ZONE $4 AS start_at,
               (((now() AT TIME ZONE $4)::date + 1) + $8::time) AT TIME ZONE $4 AS deadline
      ) AS timed
    `,
      [
        fixture.slotId,
        fixture.serviceId,
        guard,
        fixture.timeZone,
        fixture.localStartTime,
        fixture.durationMinutes,
        fixture.pricePaise,
        fixture.confirmationLocalTime,
      ],
    );
    await setup.query("COMMIT");
    return guard;
  } catch (error) {
    await setup.query("ROLLBACK");
    throw error;
  } finally {
    await setup.end();
  }
}

async function main() {
  const [marker, directory] = process.argv.slice(2);
  const withExecution = marker === "--disposable-simulator-execution-fixture";
  const withDispatch =
    withExecution || marker === "--disposable-simulator-dispatch-fixture";
  if (
    (!withDispatch && marker !== "--disposable-simulator-fixture") ||
    !directory ||
    process.argv.length !== 4
  )
    throw new Error("Expected explicit disposable simulator fixture directory");
  const root = resolve(directory);
  const fixtureDir = await stat(root);
  if (!fixtureDir.isDirectory() || (fixtureDir.mode & 0o077) !== 0)
    throw new Error("Fixture directory is not private");
  const runtimeUrl = localDatabase(process.env.DATABASE_URL, "ordelan_runtime");
  const migrateUrl = localDatabase(
    process.env.DATABASE_MIGRATION_URL,
    "ordelan_migrator",
  );
  if (runtimeUrl.port !== migrateUrl.port)
    throw new Error("Fixture database ports differ");
  const readyFile = join(root, "simulator-session.json");
  const dispatchFile = join(root, "dispatch-operator-session.json");
  const [key, cert, fixtureText, dispatchSql, executionSql] = await Promise.all(
    [
      readFile(join(root, "key.pem")),
      readFile(join(root, "cert.pem")),
      readFile(
        new URL(
          "../../../packages/contracts/staging-booking-fixture.json",
          import.meta.url,
        ),
        "utf8",
      ),
      withDispatch
        ? readFile(
            new URL(
              "../../../infrastructure/mobile/booking-preview/isolated-dispatch-schema.sql",
              import.meta.url,
            ),
            "utf8",
          )
        : null,
      withExecution
        ? readFile(
            new URL(
              "../../../infrastructure/mobile/booking-preview/isolated-execution-schema.sql",
              import.meta.url,
            ),
            "utf8",
          )
        : null,
    ],
  );
  const fixture = JSON.parse(fixtureText);
  const roles = withDispatch ? ["customer", "admin", "partner"] : ["customer"];
  const actors = roles.map((role) => ({
    role,
    userId: randomUUID(),
    subject: randomUUID(),
    sessionId: randomUUID(),
  }));
  const [{ userId }] = actors;
  const guardId = await seed(
    migrateUrl.href,
    fixture,
    actors.map((actor) => actor.userId),
    dispatchSql,
    executionSql,
  );
  const keys = await generateKeyPair("ES256");
  const jwk = {
    ...(await exportJWK(keys.publicKey)),
    kid: randomUUID(),
    alg: "ES256",
  };
  const issuerBase = "https://ordelan-simulator-fixture.invalid";
  const issuer = issuerBase + "/auth/v1";
  function signActor({ subject, sessionId, role }) {
    return new SignJWT({
      iss: issuer,
      aud: "authenticated",
      sub: subject,
      session_id: sessionId,
      aal: role === "admin" ? "aal2" : "aal1",
      role: "authenticated",
      is_anonymous: false,
    })
      .setIssuedAt()
      .setExpirationTime("20m")
      .setProtectedHeader({ alg: "ES256", kid: jwk.kid })
      .sign(keys.privateKey);
  }
  const tokens = await Promise.all(actors.map(signActor));
  const pool = new Pool({
    connectionString: runtimeUrl.href,
    connectionTimeoutMillis: 2000,
    statement_timeout: 8000,
  });
  pool.on("error", () =>
    console.error("Synthetic booking database connection failed"),
  );
  const dispatchScope = withDispatch
    ? { guardId, partnerId: actors[2].userId }
    : undefined;
  const booking = new PostgresStagingBooking(pool, dispatchScope);
  const store = withDispatch
    ? new PostgresIsolatedDispatch(pool, userId)
    : null;
  const dispatch =
    store && dispatchScope
      ? new IsolatedStagingDispatch(store, {
          adminId: actors[1].userId,
          partnerId: dispatchScope.partnerId,
          slotId: fixture.slotId,
        })
      : undefined;
  const execution = withExecution
    ? new IsolatedStagingExecution(new PostgresIsolatedExecution(pool), {
        customerId: userId,
        partnerId: actors[2].userId,
        slotId: fixture.slotId,
      })
    : undefined;
  class SimulatorBookingFixture {}
  Module({
    imports: [
      StagingBookingModule.register(
        {
          supabaseUrl: issuerBase,
          fetchJwks: async () => globalThis.Response.json({ keys: [jwk] }),
          trustedState: {
            async lookup(tuple) {
              if (tuple.issuer !== issuer) return null;
              const actor = actors.find(
                ({ subject, sessionId }) =>
                  tuple.subject === subject && tuple.sessionId === sessionId,
              );
              return actor
                ? { userId: actor.userId, roles: [actor.role] }
                : null;
            },
          },
        },
        execution
          ? new IsolatedBookingExecutionRead(booking, execution)
          : store
            ? new IsolatedBookingDispatchRead(booking, store, fixture.slotId)
            : booking,
        dispatch,
        withDispatch
          ? new PostgresIsolatedFounderQueue(pool, {
              founderId: actors[1].userId,
              customerId: userId,
              slotId: fixture.slotId,
            })
          : undefined,
        execution,
      ),
    ],
  })(SimulatorBookingFixture);
  let app;
  let wroteSession = false;
  let wroteDispatchSession = false;
  let executionSessions;
  let refreshExecutionSession;
  let tcpConnections = 0;
  let tlsConnections = 0;
  let certificateAlerts = 0;
  let otherTlsErrors = 0;
  try {
    app = await NestFactory.create(
      SimulatorBookingFixture,
      new FastifyAdapter({
        https: { key, cert },
        genReqId: () => randomUUID(),
        requestIdHeader: false,
      }),
      { logger: false, abortOnError: false },
    );
    app
      .getHttpAdapter()
      .getInstance()
      .addHook("onResponse", async (request, reply) => {
        const route =
          request.url === "/v1/quotes"
            ? "quote"
            : request.url === "/v1/bookings"
              ? "request"
              : /^\/v1\/bookings\/[a-f0-9-]{36}$/i.test(request.url)
                ? "read"
                : null;
        if (route) console.log(`fixture-http: ${route} ${reply.statusCode}`);
      });
    // Keep only counters from the disposable loopback transport. Never log
    // exception messages, request headers, credentials, or client addresses.
    const server = app.getHttpServer();
    server.on("connection", () => tcpConnections++);
    server.on("secureConnection", () => tlsConnections++);
    server.on("tlsClientError", (error) => {
      if (
        [
          "ERR_SSL_SSLV3_ALERT_BAD_CERTIFICATE",
          "ERR_SSL_SSLV3_ALERT_CERTIFICATE_UNKNOWN",
          "ERR_SSL_TLSV1_ALERT_UNKNOWN_CA",
          "ERR_SSL_SSLV3_ALERT_CERTIFICATE_EXPIRED",
        ].includes(error.code)
      )
        certificateAlerts++;
      else otherTlsErrors++;
    });
    await app.listen(0, "127.0.0.1");
    const address = app.getHttpServer().address();
    if (address?.address !== "127.0.0.1" || !address.port)
      throw new Error("Fixture is not loopback-bound");
    const halted = new Promise((done) => {
      process.once("SIGINT", done);
      process.once("SIGTERM", done);
    });
    const origin = `https://127.0.0.1:${address.port}`;
    if (withDispatch) {
      await writeFile(
        dispatchFile,
        JSON.stringify({
          origin,
          founder: tokens[1],
          partner: tokens[2],
          partnerId: actors[2].userId,
        }),
        { flag: "wx", mode: 0o600 },
      );
      wroteDispatchSession = true;
    }
    const customerSession = {
      origin,
      bearer: tokens[0],
      scope: `ordelan-simulator:${userId}`,
      key: randomUUID(),
      ...(withExecution ? { executionEnabled: true } : {}),
      fixture: { serviceId: fixture.serviceId, slotId: fixture.slotId },
    };
    if (withExecution) {
      // The runner requests fresh short-lived credentials from this already
      // running fixture via a bounded, private process signal. Preserve the same
      // actor, database, recovery scope and booking, never open an auth endpoint.
      const executionPartnerKey = randomUUID();
      executionSessions = createExecutionSessionRefresher(
        root,
        async (role) => {
          const bearer = await signActor(
            role === "partner" ? actors[2] : actors[0],
          );
          return role === "partner"
            ? {
                origin,
                bearer,
                serviceId: fixture.serviceId,
                key: executionPartnerKey,
                executionEnabled: true,
              }
            : { ...customerSession, bearer };
        },
      );
      refreshExecutionSession = () => {
        try {
          void executionSessions
            .issueNext()
            .catch(() => process.kill(process.pid, "SIGTERM"));
        } catch {
          process.kill(process.pid, "SIGTERM");
        }
      };
      process.on("SIGUSR2", refreshExecutionSession);
    }
    const pendingSession = join(root, "native-session.pending");
    await writeFile(pendingSession, JSON.stringify(customerSession), {
      flag: "wx",
      mode: 0o600,
    });
    try {
      await link(pendingSession, readyFile);
      wroteSession = true;
    } finally {
      await unlink(pendingSession);
    }
    await halted;
  } finally {
    try {
      if (refreshExecutionSession)
        process.off("SIGUSR2", refreshExecutionSession);
      await executionSessions?.dispose();
      if (wroteSession) await unlink(readyFile);
      if (wroteDispatchSession) await unlink(dispatchFile);
    } finally {
      try {
        await app?.close();
        if (app)
          console.log(
            `fixture-transport: tcp=${tcpConnections} tls=${tlsConnections} certificate-alert=${certificateAlerts} other-tls-error=${otherTlsErrors}`,
          );
      } finally {
        await pool.end();
      }
    }
  }
}

try {
  await main();
} catch {
  console.error("Could not run the disposable booking simulator fixture.");
  process.exitCode = 1;
}
