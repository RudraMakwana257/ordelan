import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import process from "node:process";
import { URL } from "node:url";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { Pool } from "pg";
import { PostgresStagingBooking } from "../dist/booking/postgres-staging-booking.js";
import { StagingBookingModule } from "../dist/booking/staging-booking.module.js";

const issuerBase = "https://fixture.invalid";
const issuer = issuerBase + "/auth/v1";
const fixture = JSON.parse(
  await readFile(
    new URL(
      "../../../packages/contracts/staging-booking-fixture.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const { serviceId, slotId } = fixture;

export async function assertStagingBooking(t, setup, runtimeUrl) {
  const users = Array.from({ length: 4 }, (_, i) => ({
    userId: randomUUID(),
    subject: randomUUID(),
    sessionId: randomUUID(),
    roles: [i === 3 ? "partner" : "customer"],
  }));
  const guardId = randomUUID();
  const secondSlot = randomUUID();
  const expiredQuote = randomUUID();
  const pool = new Pool({
    connectionString: runtimeUrl,
    connectionTimeoutMillis: 2000,
    statement_timeout: 8000,
  });
  t.after(() => pool.end());
  t.after(async () => {
    const ids = users.map(({ userId }) => userId);
    await setup.query(
      `DELETE FROM ordelan.outbox_events WHERE aggregate_id IN (
      SELECT id FROM ordelan.staging_requested_bookings WHERE customer_id = ANY($1))`,
      [ids],
    );
    await setup.query(
      "DELETE FROM ordelan.staging_booking_request_keys WHERE customer_id = ANY($1)",
      [ids],
    );
    await setup.query(
      `DELETE FROM ordelan.staging_admission_records WHERE booking_id IN (
      SELECT id FROM ordelan.staging_requested_bookings WHERE customer_id = ANY($1))`,
      [ids],
    );
    await setup.query(
      "DELETE FROM ordelan.staging_requested_bookings WHERE customer_id = ANY($1)",
      [ids],
    );
    await setup.query(
      "DELETE FROM ordelan.staging_quotes WHERE customer_id = ANY($1)",
      [ids],
    );
    await setup.query(
      "DELETE FROM ordelan.staging_visit_slots WHERE guard_id = $1",
      [guardId],
    );
    await setup.query(
      "DELETE FROM ordelan.staging_admission_guards WHERE id = $1",
      [guardId],
    );
    await setup.query("DELETE FROM ordelan.users WHERE id = ANY($1)", [ids]);
  });
  await setup.query(
    "INSERT INTO ordelan.users (id, status) SELECT id, 'active' FROM unnest($1::uuid[]) id",
    [users.map(({ userId }) => userId)],
  );
  await setup.query(
    "INSERT INTO ordelan.staging_admission_guards (id, capacity) VALUES ($1, 1)",
    [guardId],
  );
  await setup.query(
    `INSERT INTO ordelan.staging_visit_slots (
       id, service_id, guard_id, start_at, end_at, confirmation_deadline, price_paise, quote_ttl_seconds
     ) SELECT id, $2, $3, timed.start_at,
       timed.start_at + make_interval(mins => $6), timed.deadline, $7, 300
     FROM unnest($1::uuid[]) id CROSS JOIN (
       SELECT (((now() AT TIME ZONE $4)::date + 1) + $5::time) AT TIME ZONE $4 AS start_at,
              (((now() AT TIME ZONE $4)::date + 1) + $8::time) AT TIME ZONE $4 AS deadline
     ) timed`,
    [
      [slotId, secondSlot],
      serviceId,
      guardId,
      fixture.timeZone,
      fixture.localStartTime,
      fixture.durationMinutes,
      fixture.pricePaise,
      fixture.confirmationLocalTime,
    ],
  );
  await setup.query(
    `INSERT INTO ordelan.staging_quotes
       (id, customer_id, slot_id, service_id, start_at, end_at, price_paise, expires_at)
     SELECT $1, $2, id, service_id, start_at, end_at, price_paise, now() - interval '1 second'
     FROM ordelan.staging_visit_slots WHERE id = $3`,
    [expiredQuote, users[0].userId, slotId],
  );
  const keys = await generateKeyPair("ES256");
  const jwk = {
    ...(await exportJWK(keys.publicKey)),
    kid: "staging-fixture",
    alg: "ES256",
  };
  const tokens = await Promise.all(
    users.map((u) =>
      new SignJWT({
        iss: issuer,
        aud: "authenticated",
        sub: u.subject,
        session_id: u.sessionId,
        aal: "aal1",
        role: "authenticated",
        is_anonymous: false,
      })
        .setIssuedAt()
        .setExpirationTime("5m")
        .setProtectedHeader({ alg: "ES256", kid: jwk.kid })
        .sign(keys.privateKey),
    ),
  );
  class IsolatedBookingFixture {}
  Module({
    imports: [
      StagingBookingModule.register(
        {
          supabaseUrl: issuerBase,
          fetchJwks: async () => globalThis.Response.json({ keys: [jwk] }),
          trustedState: {
            async lookup(tuple) {
              if (tuple.issuer !== issuer) return null;
              return (
                users.find(
                  (u) =>
                    u.subject === tuple.subject &&
                    u.sessionId === tuple.sessionId,
                ) ?? null
              );
            },
          },
        },
        new PostgresStagingBooking(pool),
      ),
    ],
  })(IsolatedBookingFixture);
  const adapter = new FastifyAdapter({
    genReqId: () => randomUUID(),
    requestIdHeader: false,
  });
  const app = await NestFactory.create(IsolatedBookingFixture, adapter, {
    logger: false,
  });
  t.after(() => app.close());
  await app.init();

  const send = (actor, method, url, payload, key) =>
    adapter.getInstance().inject({
      method,
      url,
      payload,
      headers: {
        ...(actor === null ? {} : { authorization: "Bearer " + tokens[actor] }),
        ...(key === undefined ? {} : { "idempotency-key": key }),
      },
    });
  function reject(response, status, code) {
    assert.equal(response.statusCode, status, response.body);
    const envelope = response.json();
    assert.equal(envelope.error.code, code);
    assert.match(envelope.error.requestId, /^[a-f0-9-]{36}$/);
  }
  const quotes = "/v1/quotes";
  const bookings = "/v1/bookings";
  reject(
    await adapter.getInstance().inject({
      method: "POST",
      url: quotes,
      payload: "{broken",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + tokens[0],
      },
    }),
    400,
    "INVALID_REQUEST",
  );
  reject(
    await send(null, "POST", quotes, { serviceId, slotId }),
    401,
    "UNAUTHENTICATED",
  );
  reject(
    await send(3, "POST", quotes, { serviceId, slotId }),
    403,
    "FORBIDDEN",
  );
  reject(
    await send(0, "POST", quotes, { serviceId, slotId, pricePaise: "1" }),
    400,
    "INVALID_REQUEST",
  );
  reject(
    await send(0, "POST", quotes, { serviceId, slotId: randomUUID() }),
    409,
    "SLOT_UNAVAILABLE",
  );
  reject(
    await send(
      0,
      "POST",
      bookings,
      { quoteId: expiredQuote, quoteVersion: 1 },
      "expired",
    ),
    409,
    "QUOTE_STALE",
  );

  const quoted = await send(0, "POST", quotes, { serviceId, slotId });
  assert.equal(quoted.statusCode, 201, quoted.body);
  assert.equal(quoted.json().pricePaise, fixture.pricePaise);
  const claim = { quoteId: quoted.json().id, quoteVersion: 1 };
  reject(await send(1, "POST", bookings, claim, "foreign"), 404, "NOT_FOUND");
  reject(await send(0, "POST", bookings, claim), 400, "INVALID_REQUEST");
  const poolWithQuery = (query, onRelease = () => {}) => ({
    async connect() {
      const db = await pool.connect();
      return {
        query: (sql, values) => query(db, sql, values),
        release(discard) {
          db.release(discard);
          onRelease(discard);
        },
      };
    },
  });
  const queryTrace = [];
  const noBeginPool = poolWithQuery(async (db, sql, values) => {
    if (sql.startsWith("BEGIN")) return db.query("SELECT 1");
    if (!sql.includes("AS isolated")) queryTrace.push(sql);
    return db.query(sql, values);
  });
  await assert.rejects(
    new PostgresStagingBooking(noBeginPool).request(
      users[0].userId,
      "same",
      claim,
    ),
    { code: "SERVICE_UNAVAILABLE" },
  );
  assert.deepEqual(queryTrace, ["ROLLBACK"]);

  const claimFailure = new Error("Synthetic booking claim failure");
  const released = [];
  const noRollbackPool = poolWithQuery(
    async (db, sql, values) => {
      if (sql.startsWith("INSERT INTO ordelan.staging_booking_request_keys"))
        throw claimFailure;
      if (sql === "ROLLBACK") return db.query("SELECT 1");
      return db.query(sql, values);
    },
    (discard) => released.push(discard),
  );
  await assert.rejects(
    new PostgresStagingBooking(noRollbackPool).request(
      users[0].userId,
      "same",
      claim,
    ),
    (error) => error === claimFailure,
  );
  assert.deepEqual(released, [true]);

  for (const [command, rowCount] of [
    ["INSERT", null],
    ["INSERT", 2],
    ["UPDATE", 0],
    ["UPDATE", 1],
    [undefined, 0],
    [undefined, 1],
  ]) {
    const afterClaim = [];
    let claimed = false;
    const malformedClaimPool = poolWithQuery(async (db, sql, values) => {
      if (sql.startsWith("INSERT INTO ordelan.staging_booking_request_keys")) {
        const result = await db.query(sql, values);
        assert.equal(result.rowCount, 1);
        claimed = true;
        return { ...result, command, rowCount };
      }
      if (claimed) afterClaim.push(sql);
      return db.query(sql, values);
    });
    await assert.rejects(
      new PostgresStagingBooking(malformedClaimPool).request(
        users[0].userId,
        "same",
        claim,
      ),
      { code: "SERVICE_UNAVAILABLE" },
    );
    assert.equal(claimed, true);
    assert.deepEqual(afterClaim, ["ROLLBACK"]);
  }
  const unconfirmedBookingIds = [];
  for (const [name, alter] of [
    ["snapshot command", (result) => ({ ...result, command: "UPDATE" })],
    ["snapshot row count", (result) => ({ ...result, rowCount: 0 })],
    [
      "snapshot booking ID",
      (result) => ({
        ...result,
        rows: [{ ...result.rows[0], id: randomUUID() }],
      }),
    ],
    ["link command", (result) => ({ ...result, command: "SELECT" })],
  ]) {
    const expectedSql = name.startsWith("snapshot")
      ? "INSERT INTO ordelan.staging_requested_bookings"
      : "UPDATE ordelan.staging_booking_request_keys";
    const afterWrite = [];
    let altered = false;
    const malformedWritePool = poolWithQuery(async (db, sql, values) => {
      if (altered) afterWrite.push(sql);
      const result = await db.query(sql, values);
      if (!sql.startsWith(expectedSql)) return result;
      assert.equal(result.rowCount, 1);
      unconfirmedBookingIds.push(values[name.startsWith("snapshot") ? 0 : 2]);
      altered = true;
      return alter(result);
    });
    await assert.rejects(
      new PostgresStagingBooking(malformedWritePool).request(
        users[0].userId,
        "same",
        claim,
      ),
      { code: "SERVICE_UNAVAILABLE" },
      name,
    );
    assert.equal(altered, true, name);
    assert.deepEqual(afterWrite, ["ROLLBACK"], name);
  }

  const missingLinkPool = poolWithQuery(async (db, sql, values) => {
    if (sql.startsWith("UPDATE ordelan.staging_booking_request_keys")) {
      unconfirmedBookingIds.push(values[2]);
      // Force a real zero-row result without changing any schema or test data.
      const result = await db.query(`${sql} AND FALSE`, values);
      assert.equal(result.rowCount, 0);
      return result;
    }
    return db.query(sql, values);
  });
  await assert.rejects(
    new PostgresStagingBooking(missingLinkPool).request(
      users[0].userId,
      "same",
      claim,
    ),
    { code: "SERVICE_UNAVAILABLE" },
  );
  assert.equal(unconfirmedBookingIds.length, 5);

  const abortingPool = poolWithQuery(async (db, sql, values) => {
    // Lose the transaction after the request writes have succeeded.
    if (sql === "COMMIT") {
      await assert.rejects(db.query("SELECT 1 / 0"), { code: "22012" });
    }
    const result = await db.query(sql, values);
    if (sql === "COMMIT") assert.equal(result.command, "ROLLBACK");
    return result;
  });
  await assert.rejects(
    new PostgresStagingBooking(abortingPool).request(
      users[0].userId,
      "same",
      claim,
    ),
    { code: "SERVICE_UNAVAILABLE" },
  );
  const rolledBack = await setup.query(
    `SELECT
       NOT EXISTS (SELECT 1 FROM ordelan.staging_requested_bookings WHERE quote_id = $1) AS no_booking,
       NOT EXISTS (SELECT 1 FROM ordelan.staging_booking_request_keys WHERE customer_id = $2) AS no_key,
       NOT EXISTS (SELECT 1 FROM ordelan.staging_admission_records WHERE guard_id = $3) AS no_admission,
       NOT EXISTS (SELECT 1 FROM ordelan.outbox_events WHERE aggregate_id = ANY($4::uuid[])) AS no_outbox`,
    [claim.quoteId, users[0].userId, guardId, unconfirmedBookingIds],
  );
  assert.deepEqual(rolledBack.rows, [
    { no_booking: true, no_key: true, no_admission: true, no_outbox: true },
  ]);
  const retry = await Promise.all([
    send(0, "POST", bookings, claim, "same"),
    send(0, "POST", bookings, claim, "same"),
  ]);
  assert.deepEqual(
    retry.map((r) => r.statusCode),
    [201, 201],
    retry.map((r) => r.body).join("\n"),
  );
  const booking = retry[0].json();
  assert.deepEqual(retry[1].json(), booking);
  assert.equal(booking.status, "REQUESTED");
  assert.equal(booking.pricePaise, fixture.pricePaise);
  reject(
    await send(0, "POST", bookings, { ...claim, quoteVersion: 2 }, "same"),
    409,
    "IDEMPOTENCY_CONFLICT",
  );
  reject(await send(1, "GET", bookings + "/" + booking.id), 404, "NOT_FOUND");
  assert.deepEqual(
    (await send(0, "GET", bookings + "/" + booking.id)).json(),
    booking,
  );
  reject(
    await send(0, "GET", bookings + "/invalid-id"),
    400,
    "INVALID_REQUEST",
  );
  const otherPool = new Pool({
    connectionString: process.env.DATABASE_MIGRATION_URL,
  });
  try {
    await assert.rejects(
      new PostgresStagingBooking(otherPool).read(users[0].userId, booking.id),
      { code: "SERVICE_UNAVAILABLE" },
    );
  } finally {
    await otherPool.end();
  }
  const another = await send(2, "POST", quotes, {
    serviceId,
    slotId: secondSlot,
  });
  assert.equal(another.statusCode, 201, another.body);
  reject(
    await send(
      2,
      "POST",
      bookings,
      { quoteId: another.json().id, quoteVersion: 1 },
      "other-slot",
    ),
    409,
    "ADMISSION_FULL",
  );
  const persisted = await setup.query(
    `SELECT
    (SELECT count(*)::int FROM ordelan.staging_admission_records WHERE guard_id = $1) AS claims,
    (SELECT count(*)::int FROM ordelan.outbox_events WHERE aggregate_id = $2
      AND payload->>'type' = 'BookingRequested') AS events`,
    [guardId, booking.id],
  );
  assert.deepEqual(persisted.rows, [{ claims: 1, events: 1 }]);
  await assert.rejects(
    pool.query("UPDATE ordelan.staging_admission_guards SET capacity = 500"),
    { code: "42501" },
  );
  await assert.rejects(
    pool.query("DELETE FROM ordelan.staging_requested_bookings WHERE id = $1", [
      booking.id,
    ]),
    { code: "42501" },
  );
}
