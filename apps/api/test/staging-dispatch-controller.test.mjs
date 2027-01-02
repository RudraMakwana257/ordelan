import "reflect-metadata";
import assert from "node:assert/strict";
import console from "node:console";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { AuthModule } from "../dist/auth/auth.module.js";
import { IsolatedBookingExecutionRead } from "../dist/booking/isolated-booking-execution-read.js";
import { FounderQueuePort } from "../dist/booking/isolated-founder-queue.js";
import { IsolatedStagingDispatch } from "../dist/booking/isolated-staging-dispatch.js";
import { IsolatedStagingExecution } from "../dist/booking/isolated-staging-execution.js";
import { BookingFailure } from "../dist/booking/staging-booking.port.js";
import { StagingFounderQueueController } from "../dist/booking/staging-founder-queue.controller.js";
import { StagingDispatchController } from "../dist/booking/staging-dispatch.controller.js";
import {
  DispatchFailure,
  StagingDispatchPort,
} from "../dist/booking/staging-dispatch.port.js";

test("the optional execution overlay preserves receipts for other booking owners", async () => {
  const scope = {
    customerId: randomUUID(),
    partnerId: randomUUID(),
    slotId: randomUUID(),
  };
  const otherCustomer = randomUUID();
  const receipt = { id: randomUUID(), version: 1, status: "REQUESTED" };
  const fixtureReceipt = { ...receipt, id: randomUUID() };
  const executionReads = [];
  const projection = new IsolatedBookingExecutionRead(
    {
      async read(customerId, bookingId) {
        if (customerId === otherCustomer && bookingId === receipt.id)
          return receipt;
        if (customerId === scope.customerId && bookingId === fixtureReceipt.id)
          return fixtureReceipt;
        throw new BookingFailure("NOT_FOUND");
      },
    },
    new IsolatedStagingExecution(
      {
        async read(bookingId, readScope) {
          executionReads.push([bookingId, readScope]);
          return { bookingId, version: 2, status: "ASSIGNED" };
        },
      },
      scope,
    ),
  );
  assert.deepEqual(await projection.read(otherCustomer, receipt.id), receipt);
  await assert.rejects(projection.read(otherCustomer, fixtureReceipt.id), {
    code: "NOT_FOUND",
  });
  assert.deepEqual(executionReads, []);
  assert.deepEqual(await projection.read(scope.customerId, fixtureReceipt.id), {
    ...fixtureReceipt,
    version: 2,
    status: "ASSIGNED",
  });
  assert.deepEqual(executionReads, [[fixtureReceipt.id, scope]]);
});

test("the execution overlay rejects progress for a different booking", async () => {
  const scope = {
    customerId: randomUUID(),
    partnerId: randomUUID(),
    slotId: randomUUID(),
  };
  const receipt = { id: randomUUID(), version: 1, status: "REQUESTED" };
  const projection = new IsolatedBookingExecutionRead(
    { read: async () => receipt },
    new IsolatedStagingExecution(
      {
        async read() {
          return { bookingId: randomUUID(), version: 2, status: "ASSIGNED" };
        },
      },
      scope,
    ),
  );
  await assert.rejects(projection.read(scope.customerId, receipt.id), {
    code: "SERVICE_UNAVAILABLE",
  });
});

test("the execution overlay cannot regress the booking version or change status at the same version", async (t) => {
  const customerId = randomUUID();
  const receipt = { id: randomUUID(), version: 2, status: "ASSIGNED" };
  for (const [version, status] of [
    [1, "ASSIGNED"],
    [1, "REQUESTED"],
    [2, "EN_ROUTE"],
  ]) {
    await t.test(`version ${version}, status ${status}`, async () => {
      const projection = new IsolatedBookingExecutionRead(
        { read: async () => receipt },
        {
          readCustomer: async () => ({
            bookingId: receipt.id,
            version,
            status,
          }),
        },
      );
      await assert.rejects(projection.read(customerId, receipt.id), {
        code: "SERVICE_UNAVAILABLE",
      });
    });
  }
});

test("the execution overlay preserves an equal snapshot and accepts an advanced version", async () => {
  const customerId = randomUUID();
  const receipt = { id: randomUUID(), version: 2, status: "ASSIGNED" };
  for (const [version, status] of [
    [2, "ASSIGNED"],
    [3, "EN_ROUTE"],
  ]) {
    const projection = new IsolatedBookingExecutionRead(
      { read: async () => receipt },
      {
        readCustomer: async () => ({ bookingId: receipt.id, version, status }),
      },
    );
    assert.deepEqual(await projection.read(customerId, receipt.id), {
      ...receipt,
      version,
      status,
    });
  }
});

test("synthetic acceptance checks the locked identity and receipt before commit", async (t) => {
  const scope = { adminId: "founder", partnerId: "partner", slotId: "slot" };
  const input = { offerId: "offer", offerVersion: 1, key: "synthetic" };
  const now = new Date("2030-01-02T09:00:00Z");
  const cutoff = new Date("2030-01-02T10:00:00Z");
  const booking = {
    bookingId: "booking",
    slotId: scope.slotId,
    version: 1,
    status: "REQUESTED",
    cutoff,
  };
  const offer = {
    id: input.offerId,
    partnerId: scope.partnerId,
    bookingId: booking.bookingId,
    version: input.offerVersion,
    status: "OPEN",
    expiresAt: cutoff,
  };
  const receipt = {
    id: offer.id,
    bookingId: booking.bookingId,
    version: 2,
    status: "ACCEPTED",
    acceptedAt: now.toISOString(),
  };

  for (const [name, locked, lockedBooking, returned, traceExpected] of [
    ["wrong locked offer", { ...offer, id: "other" }, booking, receipt, []],
    [
      "wrong locked partner",
      { ...offer, partnerId: "other" },
      booking,
      receipt,
      [],
    ],
    [
      "wrong locked booking",
      { ...offer, bookingId: "other" },
      booking,
      receipt,
      [],
    ],
    ["wrong locked slot", offer, { ...booking, slotId: "other" }, receipt, []],
    [
      "wrong receipt offer",
      offer,
      booking,
      { ...receipt, id: "other" },
      ["append"],
    ],
    [
      "wrong receipt booking",
      offer,
      booking,
      { ...receipt, bookingId: "other" },
      ["append"],
    ],
    [
      "wrong receipt version",
      offer,
      booking,
      { ...receipt, version: 3 },
      ["append"],
    ],
    [
      "wrong receipt status",
      offer,
      booking,
      { ...receipt, status: "OPEN" },
      ["append"],
    ],
    ["matching receipt commits", offer, booking, receipt, ["append", "commit"]],
  ]) {
    await t.test(name, async () => {
      const trace = [];
      const dispatch = new IsolatedStagingDispatch(
        {
          async transaction(work) {
            const result = await work({
              claimAccept: async () => null,
              lockOffer: async () => ({
                offer: locked,
                booking: lockedBooking,
              }),
              now: async () => now,
              async acceptOffer() {
                trace.push("append");
                return returned;
              },
            });
            trace.push("commit");
            return result;
          },
        },
        scope,
      );
      const acceptance = dispatch.accept(scope.partnerId, input);
      if (traceExpected.includes("commit"))
        assert.deepEqual(await acceptance, receipt);
      else await assert.rejects(acceptance, { code: "SERVICE_UNAVAILABLE" });
      assert.deepEqual(trace, traceExpected);
    });
  }
});

test("dispatch unavailability logs the request ID returned to the caller", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const request = { id: "req-dispatch", actor: { userId: randomUUID() } };
  const expectedLog = JSON.stringify({
    event: "staging_dispatch_unavailable",
    requestId: request.id,
  });

  for (const [cause, expectedCode, expectedStatus] of [
    [new DispatchFailure("SERVICE_UNAVAILABLE"), "SERVICE_UNAVAILABLE", 503],
    [new BookingFailure("SERVICE_UNAVAILABLE"), "SERVICE_UNAVAILABLE", 503],
    [new Error("synthetic database detail"), "SERVICE_UNAVAILABLE", 503],
    [new DispatchFailure("NOT_FOUND"), "NOT_FOUND", 404],
  ]) {
    log.mock.resetCalls();
    const controller = new StagingDispatchController({
      async list() {
        throw cause;
      },
    });
    await assert.rejects(controller.list(request, {}, undefined), (error) => {
      assert.equal(error.getStatus(), expectedStatus);
      const { code, requestId } = error.getResponse().error;
      assert.equal(code, expectedCode);
      assert.equal(requestId, request.id);
      return true;
    });
    assert.deepEqual(
      log.mock.calls.map(({ arguments: args }) => args),
      expectedStatus === 503 ? [[expectedLog]] : [],
    );
  }
});

test("isolated dispatch HTTP passes only verified actors to the dispatch port", async (t) => {
  const base = "https://dispatch-fixture.invalid";
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const publicJwk = {
    ...(await exportJWK(publicKey)),
    alg: "ES256",
    kid: "dispatch-test",
    use: "sig",
  };
  const users = Object.fromEntries(
    ["admin", "otherAdmin", "partner", "other", "customer"].map((role) => [
      role,
      {
        userId: randomUUID(),
        subject: randomUUID(),
        sessionId: randomUUID(),
        roles: [{ other: "partner", otherAdmin: "admin" }[role] ?? role],
      },
    ]),
  );
  async function headers(who, aal = "aal1") {
    const actor = users[who];
    const token = await new SignJWT({
      session_id: actor.sessionId,
      role: "authenticated",
      aal,
      is_anonymous: false,
    })
      .setProtectedHeader({ alg: "ES256", kid: "dispatch-test" })
      .setIssuer(base + "/auth/v1")
      .setAudience("authenticated")
      .setSubject(actor.subject)
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);
    return {
      authorization: "Bearer " + token,
      "idempotency-key": "fixture-only",
    };
  }
  const bookingId = randomUUID();
  const offerId = randomUUID();
  const calls = [];
  const port = {
    async offer(actor, input) {
      calls.push(["offer", actor, input]);
      return {
        id: offerId,
        bookingId,
        version: 1,
        partnerId: users.partner.userId,
        status: "OPEN",
        expiresAt: "2030-01-01T00:00:00Z",
      };
    },
    async list(actor) {
      calls.push(["list", actor]);
      return { offers: [] };
    },
    async accept(actor, input) {
      if (actor !== users.partner.userId)
        throw new DispatchFailure("NOT_FOUND");
      calls.push(["accept", actor, input]);
      return {
        id: input.offerId,
        bookingId,
        version: 2,
        status: "ACCEPTED",
        acceptedAt: "2029-12-31T23:59:00Z",
      };
    },
  };
  const queueItem = {
    bookingId,
    bookingVersion: 1,
    startAt: "2030-01-01T04:30:00Z",
    endAt: "2030-01-01T05:00:00Z",
    confirmationDeadline: "2030-01-01T03:30:00Z",
  };
  const queue = {
    async list(actorId) {
      if (actorId !== users.admin.userId)
        throw new DispatchFailure("FORBIDDEN");
      calls.push(["queue", actorId]);
      return { requests: [queueItem] };
    },
  };
  class FixtureModule {}
  Module({
    imports: [
      AuthModule.register({
        supabaseUrl: base,
        trustedState: {
          async lookup(session) {
            return (
              Object.values(users).find(
                (user) =>
                  user.sessionId === session.sessionId &&
                  user.subject === session.subject,
              ) ?? null
            );
          },
        },
        fetchJwks: async () =>
          new globalThis.Response(JSON.stringify({ keys: [publicJwk] })),
      }),
    ],
    controllers: [StagingDispatchController, StagingFounderQueueController],
    providers: [
      { provide: StagingDispatchPort, useValue: port },
      { provide: FounderQueuePort, useValue: queue },
    ],
  })(FixtureModule);
  const adapter = new FastifyAdapter();
  const app = await NestFactory.create(FixtureModule, adapter, {
    logger: false,
  });
  t.after(() => app.close());
  await app.init();
  const http = adapter.getInstance();
  await http.ready();
  const send = (url, method, headers, payload) =>
    http.inject({ method, url, headers, payload });
  const createUrl = "/v1/admin/bookings/" + bookingId + "/offers";
  const acceptUrl = "/v1/offers/" + offerId + "/accept";
  const listUrl = "/v1/partners/me/offers";
  const input = { partnerId: users.partner.userId, bookingVersion: 1 };
  assert.equal(
    (await send(createUrl, "POST", await headers("admin"), input)).statusCode,
    403,
  );
  assert.equal(
    (await send(createUrl, "POST", await headers("partner", "aal2"), input))
      .statusCode,
    403,
  );
  assert.equal(
    (await send(listUrl, "GET", await headers("customer"))).statusCode,
    403,
  );
  assert.equal(
    (
      await send(
        listUrl + "?partnerId=" + users.other.userId,
        "GET",
        await headers("partner"),
      )
    ).statusCode,
    400,
  );
  const queueUrl = "/v1/admin/bookings/pending";
  assert.equal((await send(queueUrl, "GET")).statusCode, 401);
  assert.equal(
    (await send(queueUrl, "GET", await headers("admin"))).statusCode,
    403,
  );
  assert.equal(
    (await send(queueUrl, "GET", await headers("partner", "aal2"))).statusCode,
    403,
  );
  assert.equal(
    (await send(queueUrl, "GET", await headers("otherAdmin", "aal2")))
      .statusCode,
    403,
  );
  const founderHeaders = await headers("admin", "aal2");
  assert.equal(
    (await send(queueUrl + "?slotId=other", "GET", founderHeaders)).statusCode,
    400,
  );
  assert.deepEqual(calls, []);
  const pending = await send(queueUrl, "GET", founderHeaders);
  assert.equal(pending.statusCode, 200);
  assert.equal(pending.headers["cache-control"], "no-store");
  assert.deepEqual(pending.json(), { requests: [queueItem] });
  assert.deepEqual(calls.pop(), ["queue", users.admin.userId]);
  assert.equal(
    (await send(createUrl, "POST", await headers("admin", "aal2"), input))
      .statusCode,
    201,
  );
  assert.equal(
    (await send(listUrl, "GET", await headers("partner"))).statusCode,
    200,
  );
  const wrongPartner = await send(acceptUrl, "POST", await headers("other"), {
    offerVersion: 1,
  });
  assert.equal(wrongPartner.statusCode, 404);
  assert.equal(wrongPartner.json().error.code, "NOT_FOUND");
  assert.equal(
    (
      await send(acceptUrl, "POST", await headers("partner"), {
        offerVersion: 1,
      })
    ).statusCode,
    200,
  );
  assert.deepEqual(calls, [
    ["offer", users.admin.userId, { ...input, bookingId, key: "fixture-only" }],
    ["list", users.partner.userId],
    [
      "accept",
      users.partner.userId,
      { offerId, offerVersion: 1, key: "fixture-only" },
    ],
  ]);
});
