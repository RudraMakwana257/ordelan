import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import process from "node:process";
import test from "node:test";
import { URL } from "node:url";
import { Client, Pool } from "pg";
import { createOfferClient } from "../../partner-mobile/test-preview/offer-client.ts";
import { createStagingBookingClient } from "../../customer-mobile/app/staging-booking-client.ts";
import {
  createBookingRecovery,
  sendRecoverableBooking,
} from "../../customer-mobile/app/staging-booking-recovery.ts";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { IsolatedBookingExecutionRead } from "../dist/booking/isolated-booking-execution-read.js";
import { IsolatedStagingExecution } from "../dist/booking/isolated-staging-execution.js";
import { PostgresIsolatedExecution } from "../dist/booking/postgres-isolated-execution.js";
import { StagingBookingModule } from "../dist/booking/staging-booking.module.js";
import { IsolatedStagingDispatch } from "../dist/booking/isolated-staging-dispatch.js";
import { PostgresIsolatedDispatch } from "../dist/booking/postgres-isolated-dispatch.js";
import { PostgresStagingBooking } from "../dist/booking/postgres-staging-booking.js";

function disposable(value, expectedRole) {
  const url = new URL(value);
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.username, expectedRole);
  assert.equal(url.pathname, "/ordelan_local");
  assert.ok(url.port && url.password && !url.search && !url.hash);
  return url;
}

test("disposable PostgreSQL releases pending capacity on assignment and blocks overlapping admission", async (t) => {
  assert.equal(process.env.ORDELAN_RUN_DISPOSABLE_DISPATCH, "yes");
  const migratorUrl = disposable(
    process.env.DATABASE_MIGRATION_URL,
    "ordelan_migrator",
  );
  const runtimeUrl = disposable(process.env.DATABASE_URL, "ordelan_runtime");
  assert.equal(runtimeUrl.port, migratorUrl.port);
  const setup = new Client({ connectionString: migratorUrl.href });
  await setup.connect();
  t.after(() => setup.end());
  const pool = new Pool({
    connectionString: runtimeUrl.href,
    connectionTimeoutMillis: 2000,
    statement_timeout: 8000,
  });
  t.after(() => pool.end());
  const schema = await readFile(
    new URL(
      "../../../infrastructure/mobile/booking-preview/isolated-dispatch-schema.sql",
      import.meta.url,
    ),
    "utf8",
  );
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
  const overlapSlotId = randomUUID();
  const nextSlotId = randomUUID();
  const [customerId, adminId, partnerId, otherId, guardId] = Array.from(
    { length: 5 },
    () => randomUUID(),
  );

  await setup.query("BEGIN");
  try {
    await setup.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
      "ordelan:isolated-booking-simulator-host",
    ]);
    await setup.query("SET LOCAL ordelan.synthetic_dispatch_fixture = 'on'");
    const baseline = await setup.query(
      `SELECT has_table_privilege(
         'ordelan_runtime', 'ordelan.staging_admission_records', 'DELETE'
       ) AS can_release`,
    );
    assert.equal(baseline.rows[0].can_release, false);
    await setup.query(schema);
    await setup.query(
      await readFile(
        new URL(
          "../../../infrastructure/mobile/booking-preview/isolated-execution-schema.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    await setup.query(
      "INSERT INTO ordelan.users (id, status) SELECT i, 'active' FROM unnest($1::uuid[]) AS i",
      [[customerId, adminId, partnerId, otherId]],
    );
    await setup.query(
      "INSERT INTO ordelan.staging_admission_guards (id, capacity) VALUES ($1, 1)",
      [guardId],
    );
    await setup.query(
      `INSERT INTO ordelan.staging_visit_slots
         (id, service_id, guard_id, start_at, end_at, confirmation_deadline, price_paise, quote_ttl_seconds)
       VALUES ($1, $2, $3, now() + interval '60 min', now() + interval '90 min',
               now() + interval '30 min', $4, 300)`,
      [slotId, serviceId, guardId, fixture.pricePaise],
    );
    await setup.query(
      `INSERT INTO ordelan.staging_visit_slots
         (id, service_id, guard_id, start_at, end_at, confirmation_deadline, price_paise, quote_ttl_seconds)
       SELECT extra.id, slot.service_id, slot.guard_id, slot.start_at + extra.shift,
              slot.end_at + extra.shift, slot.confirmation_deadline, slot.price_paise, slot.quote_ttl_seconds
       FROM ordelan.staging_visit_slots slot
       CROSS JOIN (VALUES ($1::uuid, interval '15 min'), ($2::uuid, interval '30 min')) AS extra(id, shift)
       WHERE slot.id = $3`,
      [overlapSlotId, nextSlotId, slotId],
    );
    await setup.query("COMMIT");
  } catch (error) {
    await setup.query("ROLLBACK");
    throw error;
  }

  const acl = await setup.query(`SELECT
    has_table_privilege('ordelan_runtime', 'ordelan.synthetic_dispatch_offers', 'UPDATE') AS offer_write,
    has_table_privilege('ordelan_runtime', 'ordelan.synthetic_dispatch_reservations', 'DELETE') AS reservation_delete,
    has_column_privilege('ordelan_runtime', 'ordelan.synthetic_dispatch_commands', 'offer_id', 'UPDATE') AS command_finish,
    has_column_privilege('ordelan_runtime', 'ordelan.synthetic_dispatch_commands', 'request_hash', 'UPDATE') AS hash_write`);
  assert.deepEqual(acl.rows[0], {
    offer_write: false,
    reservation_delete: false,
    command_finish: true,
    hash_write: false,
  });
  const bookings = new PostgresStagingBooking(pool, { guardId, partnerId });

  const store = new PostgresIsolatedDispatch(pool, customerId);
  const executionStore = new PostgresIsolatedExecution(pool);
  let executionBeforeCommit;
  const executionScope = { customerId, partnerId, slotId };
  const execution = new IsolatedStagingExecution(
    {
      list: (scope) => executionStore.list(scope),
      read: (id, scope) => executionStore.read(id, scope),
      transaction(work) {
        const gate = executionBeforeCommit;
        executionBeforeCommit = undefined;
        return executionStore.transaction(async (tx) => {
          const receipt = await work(tx);
          if (gate) await gate();
          return receipt;
        });
      },
    },
    executionScope,
  );
  const communication = new IsolatedBookingExecutionRead(bookings, execution);
  let gateBeforeCommit;
  const dispatch = new IsolatedStagingDispatch(
    {
      listOpen: (partner, slot) => store.listOpen(partner, slot),
      transaction(work) {
        const gate = gateBeforeCommit;
        gateBeforeCommit = undefined;
        return store.transaction(async (tx) => {
          const receipt = await work(tx);
          if (gate) await gate();
          return receipt;
        });
      },
    },
    { adminId, partnerId, slotId },
  );
  const issuerBase = "https://ordelan-dispatch-fixture.invalid";
  const issuer = issuerBase + "/auth/v1";
  const keys = await generateKeyPair("ES256");
  const jwk = {
    ...(await exportJWK(keys.publicKey)),
    kid: randomUUID(),
    alg: "ES256",
  };
  const users = await Promise.all(
    [
      [customerId, "customer"],
      [adminId, "admin"],
      [partnerId, "partner"],
      [otherId, "customer"],
    ].map(async ([userId, role]) => {
      const subject = randomUUID();
      const sessionId = randomUUID();
      const token = await new SignJWT({
        iss: issuer,
        sub: subject,
        aud: "authenticated",
        session_id: sessionId,
        role: "authenticated",
        is_anonymous: false,
        aal: role === "admin" ? "aal2" : "aal1",
      })
        .setIssuedAt()
        .setExpirationTime("5m")
        .setProtectedHeader({ alg: "ES256", kid: jwk.kid })
        .sign(keys.privateKey);
      return { userId, subject, sessionId, roles: [role], token };
    }),
  );
  class SyntheticDispatchFixture {}
  Module({
    imports: [
      StagingBookingModule.register(
        {
          supabaseUrl: issuerBase,
          fetchJwks: async () => globalThis.Response.json({ keys: [jwk] }),
          trustedState: {
            async lookup(tuple) {
              if (tuple.issuer !== issuer) return null;
              const actor = users.find(
                (u) =>
                  u.subject === tuple.subject &&
                  u.sessionId === tuple.sessionId,
              );
              return actor
                ? { userId: actor.userId, roles: actor.roles }
                : null;
            },
          },
        },
        communication,
        dispatch,
        undefined,
        execution,
      ),
    ],
  })(SyntheticDispatchFixture);
  const adapter = new FastifyAdapter({
    genReqId: () => randomUUID(),
    requestIdHeader: false,
  });
  const app = await NestFactory.create(SyntheticDispatchFixture, adapter, {
    logger: false,
  });
  t.after(() => app.close());
  await app.init();
  await t.test("staging parser errors are never cached", async () => {
    for (const [status, contentType, payload] of [
      [400, "application/json", "{broken"],
      [413, "application/json", "x".repeat(1024 * 1024 + 1)],
      [415, "application/x-ordelan-fixture", "test-quote"],
    ]) {
      const response = await adapter.getInstance().inject({
        method: "POST",
        url: "/v1/quotes",
        payload,
        headers: {
          "content-type": contentType,
          authorization: "Bearer " + users[0].token,
        },
      });
      assert.equal(response.statusCode, status, response.body);
      assert.equal(response.headers["cache-control"], "no-store");
      const { error } = response.json();
      assert.equal(error.code, "INVALID_REQUEST");
      assert.match(error.requestId, /^[0-9a-f-]{36}$/);
    }
  });
  const call = async (actor, method, url, status, payload, idempotencyKey) => {
    const response = await adapter.getInstance().inject({
      method,
      url,
      payload,
      headers: {
        authorization: "Bearer " + users[actor].token,
        ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
      },
    });
    assert.equal(response.statusCode, status, response.body);
    return response.json();
  };
  let lostReceipt;
  const mobile = createStagingBookingClient({
    origin: "https://127.0.0.1:55436",
    getAccessToken: async () => users[0].token,
    // Signed requests use the same client, guards, module and SQL as the
    // fixture's HTTP routes. Injection keeps this run socket-free.
    async fetchRequest(raw, init) {
      const url = new URL(raw);
      assert.equal(url.origin, "https://127.0.0.1:55436");
      const response = await adapter.getInstance().inject({
        method: init.method,
        url: url.pathname,
        headers: init.headers,
        payload: init.body,
      });
      if (
        init.method === "POST" &&
        url.pathname === "/v1/bookings" &&
        response.statusCode === 201 &&
        !lostReceipt
      ) {
        lostReceipt = response.json();
        throw new Error("Fixture discarded the committed receipt");
      }
      return globalThis.Response.json(response.json(), {
        status: response.statusCode,
      });
    },
  });
  // Real app adapters use the same signed HTTP routes and PostgreSQL state.
  async function executionFetch(raw, init) {
    const url = new URL(raw);
    assert.equal(url.origin, "https://127.0.0.1:55436");
    const reply = await adapter.getInstance().inject({
      method: init.method,
      url: url.pathname,
      headers: init.headers,
      payload: init.body,
    });
    return globalThis.Response.json(reply.json(), { status: reply.statusCode });
  }
  const executionMobile = createStagingBookingClient({
    origin: "https://127.0.0.1:55436",
    getAccessToken: async () => users[0].token,
    fetchRequest: executionFetch,
    executionEnabled: true,
  });
  const partnerMobile = createOfferClient(
    { origin: "https://127.0.0.1:55436", bearer: users[2].token, serviceId },
    executionFetch,
  );
  const quote = await mobile.quote({ serviceId, slotId });
  const requestInput = { quoteId: quote.id, quoteVersion: quote.version };
  const persisted = new Map();
  const newStore = () =>
    createBookingRecovery(
      {
        async getItem(key) {
          return persisted.get(key) ?? null;
        },
        async setItem(key, value) {
          persisted.set(key, value);
        },
      },
      "signed-synthetic-preview",
    );
  const send = ({ quote: requestedQuote, key }) =>
    mobile.send(
      { quoteId: requestedQuote.id, quoteVersion: requestedQuote.version },
      key,
    );
  const attempt = {
    quote: { id: quote.id, version: quote.version },
    key: "customer-request",
  };
  const persistedRequests = `SELECT
    (SELECT count(*)::int FROM ordelan.staging_requested_bookings) AS bookings,
    (SELECT count(*)::int FROM ordelan.staging_booking_request_keys) AS claims,
    (SELECT count(*)::int FROM ordelan.staging_admission_records) AS admissions,
    (SELECT count(*)::int FROM ordelan.outbox_events) AS events`;
  const before = await setup.query(persistedRequests);
  // Only the disposable schema uses this trigger. An acknowledged INSERT 0 0
  // must not be treated as a persisted capacity record.
  await setup.query(`
    CREATE FUNCTION ordelan.skip_fixture_admission() RETURNS trigger
    LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END; $$;
    CREATE TRIGGER skip_fixture_admission BEFORE INSERT
      ON ordelan.staging_admission_records FOR EACH ROW
      EXECUTE FUNCTION ordelan.skip_fixture_admission();
  `);
  try {
    const rejected = await call(
      0,
      "POST",
      "/v1/bookings",
      503,
      requestInput,
      attempt.key,
    );
    assert.equal(rejected.error.code, "SERVICE_UNAVAILABLE");
    const after = await setup.query(persistedRequests);
    assert.deepEqual(after.rows, before.rows);
  } finally {
    await setup.query(`
      DROP TRIGGER skip_fixture_admission ON ordelan.staging_admission_records;
      DROP FUNCTION ordelan.skip_fixture_admission();
    `);
  }
  // The same quote and key are usable after rolling back the failed write.
  await assert.rejects(
    sendRecoverableBooking(newStore(), attempt, "fresh", send, () => false),
    /discarded/,
  );
  const resumed = newStore();
  assert.deepEqual(await resumed.load(), { kind: "retryable", attempt });
  const receipt = await sendRecoverableBooking(
    resumed,
    attempt,
    "retry",
    send,
    () => false,
  );
  assert.deepEqual(receipt, lostReceipt);
  assert.equal(receipt.status, "REQUESTED");
  assert.equal(receipt.version, 1);
  const bookingId = receipt.id;
  const overlapQuote = await mobile.quote({ serviceId, slotId: overlapSlotId });
  const nextQuote = await mobile.quote({ serviceId, slotId: nextSlotId });
  assert.equal(nextQuote.startAt, receipt.endAt);
  const nextInput = { quoteId: nextQuote.id, quoteVersion: nextQuote.version };
  const nextKey = "next-customer-request";
  assert.equal(
    (await call(0, "POST", "/v1/bookings", 409, nextInput, nextKey)).error.code,
    "ADMISSION_FULL",
  );
  const offerInput = {
    bookingId,
    partnerId,
    bookingVersion: 1,
    key: "one-offer",
  };
  await assert.rejects(dispatch.offer(otherId, offerInput), {
    code: "FORBIDDEN",
  });
  await assert.rejects(
    dispatch.offer(adminId, { ...offerInput, bookingVersion: 2 }),
    { code: "BOOKING_CONFLICT" },
  );
  const offerUrl = "/v1/admin/bookings/" + bookingId + "/offers";
  const [offer, sameOffer] = await Promise.all([
    call(
      1,
      "POST",
      offerUrl,
      201,
      { partnerId, bookingVersion: 1 },
      "one-offer",
    ),
    dispatch.offer(adminId, offerInput),
  ]);
  assert.deepEqual(offer, sameOffer);
  await assert.rejects(
    dispatch.offer(adminId, { ...offerInput, bookingVersion: 2 }),
    { code: "IDEMPOTENCY_CONFLICT" },
  );
  await assert.rejects(dispatch.list(otherId), { code: "FORBIDDEN" });
  assert.deepEqual(
    (await dispatch.list(partnerId)).offers.map((o) => o.id),
    [offer.id],
  );
  await assert.rejects(bookings.read(otherId, bookingId), {
    code: "NOT_FOUND",
  });
  const ownerUrl = "/v1/bookings/" + bookingId;
  await t.test("Customer booking status rejects unsupported query parameters", async () => {
    const response = await adapter.getInstance().inject({
      method: "GET",
      url: ownerUrl + "?view=synthetic",
      headers: { authorization: "Bearer " + users[0].token },
    });
    assert.equal(response.statusCode, 400, response.body);
    assert.equal(response.headers["cache-control"], "no-store");
    const { error } = response.json();
    assert.equal(error.code, "INVALID_REQUEST");
    assert.match(error.requestId, /^[0-9a-f-]{36}$/);
  });
  assert.deepEqual(await call(0, "GET", ownerUrl, 200), receipt);
  await call(3, "GET", ownerUrl, 404);
  assert.deepEqual(
    (await call(2, "GET", "/v1/partners/me/offers", 200)).offers.map(
      (o) => o.id,
    ),
    [offer.id],
  );

  const accept = { offerId: offer.id, offerVersion: 1, key: "one-accept" };
  await assert.rejects(dispatch.accept(otherId, accept), { code: "NOT_FOUND" });
  await assert.rejects(
    dispatch.accept(partnerId, { ...accept, offerVersion: 2 }),
    { code: "OFFER_CONFLICT" },
  );
  await setup.query(
    `INSERT INTO ordelan.outbox_events (event_id, aggregate_id, sequence, payload)
     VALUES ($1, $2, 2, '{"type":"SyntheticTestBlocker","version":1,"data":{}}')`,
    [randomUUID(), bookingId],
  );
  await assert.rejects(dispatch.accept(partnerId, accept), { code: "23505" });
  const rollback = await setup.query(`SELECT
    (SELECT count(*)::int FROM ordelan.synthetic_dispatch_reservations) AS reservations,
    (SELECT count(*)::int FROM ordelan.synthetic_dispatch_commands WHERE operation = 'accept') AS accepts,
    (SELECT count(*)::int FROM ordelan.staging_admission_records) AS admissions`);
  assert.deepEqual(rollback.rows[0], {
    reservations: 0,
    accepts: 0,
    admissions: 1,
  });
  assert.equal(
    (await call(0, "POST", "/v1/bookings", 409, nextInput, nextKey)).error.code,
    "ADMISSION_FULL",
  );
  assert.equal((await dispatch.list(partnerId)).offers.length, 1);
  assert.deepEqual(await call(0, "GET", ownerUrl, 200), receipt);
  await setup.query(
    "DELETE FROM ordelan.outbox_events WHERE aggregate_id = $1 AND sequence = 2",
    [bookingId],
  );

  const atCommit = Promise.withResolvers();
  const release = Promise.withResolvers();
  gateBeforeCommit = async () => {
    atCommit.resolve();
    await release.promise;
  };
  const firstAcceptance = call(
    2,
    "POST",
    "/v1/offers/" + offer.id + "/accept",
    200,
    { offerVersion: 1 },
    "one-accept",
  );
  let sameAcceptancePromise;
  try {
    await Promise.race([
      atCommit.promise,
      firstAcceptance.then(() =>
        assert.fail("Acceptance committed before the gate"),
      ),
    ]);
    sameAcceptancePromise = dispatch.accept(partnerId, accept);
    // A separate owned read sees only the historical REQUESTED snapshot while
    // the reservation, journal and event have been written but not committed.
    assert.deepEqual(await mobile.read(bookingId), receipt);
    const pending = await setup.query(
      "SELECT booking_id FROM ordelan.staging_admission_records WHERE guard_id = $1",
      [guardId],
    );
    assert.deepEqual(pending.rows, [{ booking_id: bookingId }]);
  } finally {
    release.resolve();
  }
  const [settled, sameAcceptance] = await Promise.all([
    firstAcceptance,
    sameAcceptancePromise,
  ]);
  assert.deepEqual(settled, sameAcceptance);
  assert.equal(settled.bookingId, bookingId);
  assert.equal(settled.status, "ACCEPTED");
  assert.equal(settled.version, 2);
  assert.deepEqual(await dispatch.list(partnerId), { offers: [] });
  await assert.rejects(
    dispatch.accept(partnerId, { ...accept, key: "other-accept" }),
    { code: "OFFER_CONFLICT" },
  );
  assert.deepEqual(await dispatch.offer(adminId, offerInput), offer);
  assert.deepEqual(
    await call(
      0,
      "POST",
      "/v1/bookings",
      201,
      requestInput,
      "customer-request",
    ),
    receipt,
  );
  assert.deepEqual(await call(0, "GET", ownerUrl, 200), {
    ...receipt,
    status: "ASSIGNED",
    version: 2,
  });
  assert.deepEqual(await mobile.read(bookingId), {
    ...receipt,
    status: "ASSIGNED",
    version: 2,
  });
  await call(3, "GET", ownerUrl, 404);
  const overlap = await call(
    0,
    "POST",
    "/v1/bookings",
    409,
    { quoteId: overlapQuote.id, quoteVersion: overlapQuote.version },
    "overlapping-customer-request",
  );
  assert.equal(overlap.error.code, "SLOT_UNAVAILABLE");
  const durable = await setup.query(
    `SELECT
    (SELECT count(*)::int FROM ordelan.staging_requested_bookings) AS bookings,
    (SELECT count(*)::int FROM ordelan.staging_booking_request_keys) AS claims,
    (SELECT count(*)::int FROM ordelan.synthetic_dispatch_offers) AS offers,
    (SELECT count(*)::int FROM ordelan.synthetic_dispatch_commands) AS commands,
    (SELECT count(*)::int FROM ordelan.staging_admission_records) AS admissions,
    (SELECT count(*)::int FROM ordelan.synthetic_dispatch_reservations r
       JOIN ordelan.staging_requested_bookings b ON b.id = r.booking_id
       WHERE b.id = $1 AND r.partner_id = $2 AND r.start_at = b.start_at AND r.end_at = b.end_at) AS reservations,
    (SELECT array_agg(sequence::int ORDER BY sequence) FROM ordelan.outbox_events WHERE aggregate_id = $1) AS sequences`,
    [bookingId, partnerId],
  );
  assert.deepEqual(durable.rows[0], {
    bookings: 1,
    claims: 1,
    offers: 1,
    commands: 2,
    admissions: 0,
    reservations: 1,
    sequences: [1, 2],
  });
  // Explicit test-only execution on the committed original booking.
  const executionUrl = (action) => `/v1/bookings/${bookingId}/${action}`;
  const jobsUrl = "/v1/partners/me/jobs";
  const listAssigned = await call(2, "GET", jobsUrl, 200);
  assert.deepEqual(listAssigned.jobs, [
    {
      bookingId,
      version: 2,
      status: "ASSIGNED",
      serviceId,
      startAt: receipt.startAt,
      endAt: receipt.endAt,
    },
  ]);
  assert.deepEqual(await partnerMobile.listJobs(), listAssigned.jobs[0]);
  await call(0, "GET", jobsUrl, 403);
  await call(
    0,
    "POST",
    executionUrl("en-route"),
    403,
    { bookingVersion: 2 },
    "wrong-role",
  );
  await call(
    2,
    "POST",
    executionUrl("start"),
    409,
    { bookingVersion: 2 },
    "skip-start",
  );
  await call(
    2,
    "POST",
    executionUrl("en-route"),
    400,
    { bookingVersion: 2, actorId: customerId },
    "extra-field",
  );
  await call(
    2,
    "POST",
    `/v1/bookings/${randomUUID()}/en-route`,
    404,
    { bookingVersion: 2 },
    "wrong-booking",
  );
  await call(
    2,
    "POST",
    executionUrl("en-route"),
    409,
    { bookingVersion: 1 },
    "stale-version",
  );
  const beforeAdvance = Promise.withResolvers();
  const finishAdvance = Promise.withResolvers();
  executionBeforeCommit = async () => {
    beforeAdvance.resolve();
    await finishAdvance.promise;
  };
  const route = call(
    2,
    "POST",
    executionUrl("en-route"),
    200,
    { bookingVersion: 2 },
    "execution-en-route",
  );
  let duplicateRoute;
  try {
    await Promise.race([
      beforeAdvance.promise,
      route.then(() => assert.fail("Execution committed before gate")),
    ]);
    assert.equal((await call(0, "GET", ownerUrl, 200)).status, "ASSIGNED");
    duplicateRoute = call(
      2,
      "POST",
      executionUrl("en-route"),
      200,
      { bookingVersion: 2 },
      "execution-en-route",
    );
  } finally {
    finishAdvance.resolve();
  }
  const routeReceipt = { bookingId, version: 3, status: "EN_ROUTE" };
  assert.deepEqual(await route, routeReceipt);
  assert.deepEqual(await duplicateRoute, routeReceipt);
  assert.equal((await call(2, "GET", jobsUrl, 200)).jobs[0].status, "EN_ROUTE");
  // A thrown transaction after append cannot expose an arrived receipt.
  executionBeforeCommit = async () => {
    throw new Error("synthetic rollback before commit");
  };
  await call(
    2,
    "POST",
    executionUrl("arrive"),
    503,
    { bookingVersion: 3 },
    "execution-arrive",
  );
  assert.equal((await call(0, "GET", ownerUrl, 200)).status, "EN_ROUTE");
  const arrived = await call(
    2,
    "POST",
    executionUrl("arrive"),
    200,
    { bookingVersion: 3 },
    "execution-arrive",
  );
  assert.deepEqual(arrived, { bookingId, version: 4, status: "ARRIVED" });
  for (const [previous, next, version] of [
    ["ARRIVED", "IN_PROGRESS", 5],
    ["IN_PROGRESS", "AWAITING_CONFIRMATION", 6],
  ]) {
    const job = await partnerMobile.listJobs();
    assert.equal(job.status, previous);
    await partnerMobile.advanceJob(job);
    assert.deepEqual(await executionMobile.read(bookingId), {
      ...receipt,
      version,
      status: next,
    });
  }
  await assert.rejects(mobile.read(bookingId), /Invalid test booking status/);
  await call(
    2,
    "POST",
    executionUrl("confirm-completion"),
    403,
    { bookingVersion: 6 },
    "not-customer",
  );
  await call(
    3,
    "POST",
    executionUrl("confirm-completion"),
    404,
    { bookingVersion: 6 },
    "not-owner",
  );
  const waitingForCustomer = await executionMobile.read(bookingId);
  assert.equal(waitingForCustomer.status, "AWAITING_CONFIRMATION");
  await Promise.all([
    executionMobile.confirmCompletion(waitingForCustomer),
    executionMobile.confirmCompletion(waitingForCustomer),
  ]);
  assert.deepEqual(await executionMobile.read(bookingId), {
    ...receipt,
    version: 7,
    status: "COMPLETED",
  });
  assert.equal((await call(0, "GET", ownerUrl, 200)).status, "COMPLETED");
  assert.equal(
    (await call(2, "GET", jobsUrl, 200)).jobs[0].status,
    "COMPLETED",
  );
  assert.deepEqual(
    await call(
      2,
      "POST",
      executionUrl("en-route"),
      200,
      { bookingVersion: 2 },
      "execution-en-route",
    ),
    routeReceipt,
  );
  assert.equal(
    (
      await call(
        2,
        "POST",
        executionUrl("en-route"),
        409,
        { bookingVersion: 3 },
        "execution-en-route",
      )
    ).error.code,
    "IDEMPOTENCY_CONFLICT",
  );
  assert.deepEqual(
    await call(
      0,
      "POST",
      "/v1/bookings",
      201,
      requestInput,
      "customer-request",
    ),
    receipt,
  );
  const executionDurable = await setup.query(
    `SELECT
    (SELECT count(*)::int FROM ordelan.synthetic_execution_history) AS history,
    (SELECT count(*)::int FROM ordelan.synthetic_execution_commands) AS claims,
    (SELECT count(*)::int FROM ordelan.synthetic_dispatch_reservations) AS reservations,
    (SELECT array_agg(sequence::int ORDER BY sequence) FROM ordelan.outbox_events WHERE aggregate_id = $1) AS sequences`,
    [bookingId],
  );
  assert.deepEqual(executionDurable.rows[0], {
    history: 5,
    claims: 5,
    reservations: 1,
    sequences: [1, 2, 3, 4, 5, 6, 7],
  });
  const nextReceipt = await call(
    0,
    "POST",
    "/v1/bookings",
    201,
    nextInput,
    nextKey,
  );
  assert.notEqual(nextReceipt.id, bookingId);
  assert.equal(nextReceipt.status, "REQUESTED");
  assert.deepEqual(await dispatch.accept(partnerId, accept), settled);
  const remaining = await setup.query(
    "SELECT booking_id FROM ordelan.staging_admission_records WHERE guard_id = $1",
    [guardId],
  );
  assert.deepEqual(remaining.rows, [{ booking_id: nextReceipt.id }]);
});
