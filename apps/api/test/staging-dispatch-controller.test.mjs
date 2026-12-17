import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { AuthModule } from "../dist/auth/auth.module.js";
import { StagingDispatchController } from "../dist/booking/staging-dispatch.controller.js";
import {
  DispatchFailure,
  StagingDispatchPort,
} from "../dist/booking/staging-dispatch.port.js";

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
    ["admin", "partner", "other", "customer"].map((role) => [
      role,
      {
        userId: randomUUID(),
        subject: randomUUID(),
        sessionId: randomUUID(),
        roles: [role === "other" ? "partner" : role],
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
    controllers: [StagingDispatchController],
    providers: [{ provide: StagingDispatchPort, useValue: port }],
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
  assert.deepEqual(calls, []);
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
