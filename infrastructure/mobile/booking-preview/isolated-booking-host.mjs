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

async function seed(connectionString, fixture, userId) {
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
    const guard = randomUUID();
    await setup.query(
      "INSERT INTO ordelan.users (id, status) VALUES ($1, 'active')",
      [userId],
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
  } catch (error) {
    await setup.query("ROLLBACK");
    throw error;
  } finally {
    await setup.end();
  }
}

async function main() {
  const [marker, directory] = process.argv.slice(2);
  if (
    marker !== "--disposable-simulator-fixture" ||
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
  const [key, cert, fixtureText] = await Promise.all([
    readFile(join(root, "key.pem")),
    readFile(join(root, "cert.pem")),
    readFile(
      new URL(
        "../../../packages/contracts/staging-booking-fixture.json",
        import.meta.url,
      ),
      "utf8",
    ),
  ]);
  const fixture = JSON.parse(fixtureText);
  const userId = randomUUID();
  const subject = randomUUID();
  const sessionId = randomUUID();
  await seed(migrateUrl.href, fixture, userId);
  const keys = await generateKeyPair("ES256");
  const jwk = {
    ...(await exportJWK(keys.publicKey)),
    kid: randomUUID(),
    alg: "ES256",
  };
  const issuerBase = "https://ordelan-simulator-fixture.invalid";
  const issuer = issuerBase + "/auth/v1";
  const bearer = await new SignJWT({
    iss: issuer,
    aud: "authenticated",
    sub: subject,
    session_id: sessionId,
    aal: "aal1",
    role: "authenticated",
    is_anonymous: false,
  })
    .setIssuedAt()
    .setExpirationTime("20m")
    .setProtectedHeader({ alg: "ES256", kid: jwk.kid })
    .sign(keys.privateKey);
  const pool = new Pool({
    connectionString: runtimeUrl.href,
    connectionTimeoutMillis: 2000,
    statement_timeout: 8000,
  });
  pool.on("error", () =>
    console.error("Synthetic booking database connection failed"),
  );
  class SimulatorBookingFixture {}
  Module({
    imports: [
      StagingBookingModule.register(
        {
          supabaseUrl: issuerBase,
          fetchJwks: async () => globalThis.Response.json({ keys: [jwk] }),
          trustedState: {
            async lookup(tuple) {
              return tuple.issuer === issuer &&
                tuple.subject === subject &&
                tuple.sessionId === sessionId
                ? { userId, roles: ["customer"] }
                : null;
            },
          },
        },
        new PostgresStagingBooking(pool),
      ),
    ],
  })(SimulatorBookingFixture);
  let app;
  let wroteSession = false;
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
    await app.listen(0, "127.0.0.1");
    const address = app.getHttpServer().address();
    if (address?.address !== "127.0.0.1" || !address.port)
      throw new Error("Fixture is not loopback-bound");
    const halted = new Promise((done) => {
      process.once("SIGINT", done);
      process.once("SIGTERM", done);
    });
    const pendingSession = join(root, "native-session.pending");
    await writeFile(
      pendingSession,
      JSON.stringify({
        origin: `https://127.0.0.1:${address.port}`,
        bearer,
        scope: `ordelan-simulator:${userId}`,
        key: randomUUID(),
        fixture: { serviceId: fixture.serviceId, slotId: fixture.slotId },
      }),
      { flag: "wx", mode: 0o600 },
    );
    try {
      await link(pendingSession, readyFile);
      wroteSession = true;
    } finally {
      await unlink(pendingSession);
    }
    await halted;
  } finally {
    try {
      if (wroteSession) await unlink(readyFile);
    } finally {
      try {
        await app?.close();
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
