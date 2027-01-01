import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { inspect } from "node:util";
import { Controller, Get, Module, Req } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { exportJWK, generateKeyPair, SignJWT, UnsecuredJWT } from "jose";
import {
  AuthModule,
  RequireApplicationRole,
} from "../dist/auth/auth.module.js";
import { AccessTokenVerifier } from "../dist/auth/access-token-verifier.js";
import { PostgresAuthState } from "../dist/auth/postgres-auth-state.js";

const projectUrl = "https://local-auth-fixture.invalid";
const issuer = `${projectUrl}/auth/v1`;
const jwksUrl = `${issuer}/.well-known/jwks.json`;

test("PostgreSQL roles must all belong to the resolved application account", async (t) => {
  const userId = randomUUID();
  const differentId = randomUUID();
  const session = { issuer, subject: randomUUID(), sessionId: randomUUID() };
  const ownRole = { user_id: userId, role_code: "customer" };
  const roleRow = { user_id: userId, role_code: "partner" };
  const database = (rows) => ({
    async query(_sql, parameters) {
      assert.deepEqual(parameters, [session.issuer, session.subject]);
      return { rows };
    },
  });
  const activeSession = async (requested) => {
    assert.deepEqual(requested, session);
    return true;
  };
  await t.test("roles from one account", async () => {
    const state = new PostgresAuthState(
      database([ownRole, roleRow]),
      activeSession,
    );
    assert.deepEqual(await state.lookup(session), {
      userId,
      roles: ["customer", "partner"],
    });
  });
  await t.test("rows from different accounts", async () => {
    const state = new PostgresAuthState(
      database([ownRole, { ...roleRow, user_id: differentId }]),
      activeSession,
    );
    await assert.rejects(state.lookup(session), {
      message: "Inconsistent application identity rows",
    });
  });
});

const identities = Object.fromEntries(
  ["customer", "partner", "admin"].map((role) => [
    role,
    {
      subject: randomUUID(),
      sessionId: randomUUID(),
      userId: randomUUID(),
      roles: [role],
    },
  ]),
);
const revoked = { ...identities.customer, sessionId: randomUUID() };
const { publicKey, privateKey } = await generateKeyPair("ES256");
const { privateKey: unrelatedKey } = await generateKeyPair("ES256");
const { publicKey: rsaPublicKey, privateKey: rsaKey } =
  await generateKeyPair("RS256");
const jwks = {
  keys: [
    {
      ...(await exportJWK(publicKey)),
      kid: "fixture-ec",
      alg: "ES256",
      use: "sig",
    },
    {
      ...(await exportJWK(rsaPublicKey)),
      kid: "fixture-rsa",
      alg: "RS256",
      use: "sig",
    },
  ],
};

function claims(identity, overrides) {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: issuer,
    aud: "authenticated",
    sub: identity.subject,
    session_id: identity.sessionId,
    iat: now - 5,
    exp: now + 60,
    aal: "aal1",
    role: "authenticated",
    is_anonymous: false,
    ...overrides,
  };
}

function token(identity, overrides = {}, options = {}) {
  return new SignJWT(claims(identity, overrides))
    .setProtectedHeader({
      alg: "ES256",
      kid: "fixture-ec",
      ...options.header,
    })
    .sign(options.signingKey ?? privateKey);
}

class FixtureController {
  customer(request) {
    return request.actor;
  }
  partner(request) {
    return request.actor;
  }
  admin(request) {
    return request.actor;
  }
}
Controller("fixture")(FixtureController);
for (const role of Object.keys(identities)) {
  const route = Object.getOwnPropertyDescriptor(
    FixtureController.prototype,
    role,
  );
  Get(role)(FixtureController.prototype, role, route);
  Req()(FixtureController.prototype, role, 0);
  RequireApplicationRole(role)(FixtureController.prototype, role, route);
}

async function fixture(t, { jwksMode = "ok" } = {}) {
  const keyRequests = [];
  const lookups = [];
  const logs = [];
  const credentials = [];
  let rolesRevoked = false;
  let unavailable = false;
  const providerDetail = "synthetic provider exception detail";
  const stateDetail = "synthetic storage exception detail";
  const methods = ["log", "error", "warn", "debug", "verbose", "fatal"];
  const logger = Object.fromEntries(
    methods.map((method) => [
      method,
      (...details) => logs.push(inspect(details)),
    ]),
  );
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      logs.push(chunk.toString());
      callback();
    },
  });

  class FixtureModule {}
  Module({
    imports: [
      AuthModule.register({
        supabaseUrl: projectUrl,
        trustedState: {
          async lookup(session) {
            lookups.push(session);
            if (unavailable) throw new Error(stateDetail);
            if (session.sessionId === revoked.sessionId) return null;

            const identity = Object.values(identities).find(
              (entry) =>
                session.issuer === issuer &&
                entry.subject === session.subject &&
                entry.sessionId === session.sessionId,
            );
            if (!identity) return null;
            return {
              userId: identity.userId,
              roles:
                rolesRevoked && identity === identities.admin
                  ? []
                  : identity.roles,
            };
          },
        },
        async fetchJwks(url, options) {
          keyRequests.push({ url, redirect: options.redirect });
          if (jwksMode === "throw") throw new Error(providerDetail);
          if (jwksMode === "timeout") {
            await setTimeout(10_000, undefined, { signal: options.signal });
          }
          if (jwksMode === "redirect") {
            return new globalThis.Response(providerDetail, {
              status: 302,
              headers: { location: "https://untrusted.example.invalid/keys" },
            });
          }
          if (jwksMode === "followed redirect" || jwksMode === "wrong URL") {
            const response = globalThis.Response.json(jwks);
            Object.defineProperties(response, {
              redirected: { value: jwksMode === "followed redirect" },
              url: {
                value:
                  jwksMode === "followed redirect"
                    ? jwksUrl
                    : "https://different-fixture.invalid/keys",
              },
            });
            return response;
          }
          if (jwksMode === "malformed") {
            return globalThis.Response.json({ diagnostic: providerDetail });
          }
          if (jwksMode === "invalid matching key") {
            return globalThis.Response.json({
              keys: [{ ...jwks.keys[0], x: "AA" }],
            });
          }
          return globalThis.Response.json(jwks);
        },
      }),
    ],
    controllers: [FixtureController],
  })(FixtureModule);

  const app = await NestFactory.create(
    FixtureModule,
    new FastifyAdapter({ logger: { stream } }),
    { logger, abortOnError: false },
  );
  t.after(async () => {
    await app.close();
    const output = logs.join("\n");
    assert.equal(
      output.includes(providerDetail),
      false,
      "Provider detail reached logs",
    );
    assert.equal(
      output.includes(stateDetail),
      false,
      "Storage detail reached logs",
    );
    for (const credential of credentials) {
      assert.equal(output.includes(credential), false, "Bearer reached logs");
    }
  });
  await app.init();
  const server = app.getHttpAdapter().getInstance();
  await server.ready();

  return {
    keyRequests,
    lookups,
    revokeAdmin: () => {
      rolesRevoked = true;
    },
    stopSessionState: () => {
      unavailable = true;
    },
    async request(role, value) {
      if (value) credentials.push(value.replace(/^Bearer +/i, ""));
      return server.inject({
        method: "GET",
        url: `/fixture/${role}`,
        headers: value ? { authorization: value } : {},
      });
    },
  };
}

function expectError(response, status, code, message) {
  assert.equal(response.statusCode, status);
  const { error } = response.json();
  assert.match(error.requestId, /.+/);
  assert.deepEqual(response.json(), {
    error: { code, message, requestId: error.requestId },
  });
}

const denied = (response) =>
  expectError(response, 403, "FORBIDDEN", "Access denied");
const unauthenticated = (response) =>
  expectError(response, 401, "UNAUTHENTICATED", "Authentication required");
const unavailable = (response) =>
  expectError(response, 503, "SERVICE_UNAVAILABLE", "Service is unavailable");
const bearer = (jwt) => `Bearer ${jwt}`;

test("trusted project configuration requires an HTTPS origin", () => {
  for (const invalid of [
    undefined,
    "http://example.invalid",
    "https://user:password@example.invalid",
    "https://example.invalid/auth/v1",
    "https://example.invalid?query=1",
    "https://example.invalid#fragment",
  ]) {
    assert.throws(() => new AccessTokenVerifier(invalid), {
      message: "SUPABASE_URL must be an HTTPS project origin",
    });
  }
});

test("signed ES256 and RS256 tokens resolve current application identity", async (t) => {
  const api = await fixture(t);
  const customer = await api.request(
    "customer",
    bearer(await token(identities.customer)),
  );
  assert.equal(customer.statusCode, 200);
  assert.deepEqual(customer.json(), { userId: identities.customer.userId });

  const partner = await api.request(
    "partner",
    bearer(
      await token(
        identities.partner,
        {},
        {
          header: { alg: "RS256", kid: "fixture-rsa" },
          signingKey: rsaKey,
        },
      ),
    ),
  );
  assert.equal(partner.statusCode, 200);
  assert.deepEqual(partner.json(), { userId: identities.partner.userId });
  assert.deepEqual(api.keyRequests, [{ url: jwksUrl, redirect: "error" }]);
  assert.deepEqual(
    api.lookups,
    ["customer", "partner"].map((role) => ({
      issuer,
      subject: identities[role].subject,
      sessionId: identities[role].sessionId,
    })),
  );
});

test("invalid credentials never reach trusted state", async (t) => {
  const api = await fixture(t);
  const customer = identities.customer;
  const now = Math.floor(Date.now() / 1000);
  const variants = [
    ["missing", undefined],
    ["wrong scheme", "Basic fixture"],
    ["bad bearer syntax", "Bearer sample token"],
    ["malformed JWT", "Bearer not.a.jwt"],
    ["unsigned", bearer(new UnsecuredJWT(claims(customer)).encode())],
    [
      "disallowed HS256",
      bearer(
        await token(
          customer,
          {},
          {
            header: { alg: "HS256" },
            signingKey: new Uint8Array(32),
          },
        ),
      ),
    ],
    [
      "wrong signature",
      bearer(await token(customer, {}, { signingKey: unrelatedKey })),
    ],
    [
      "unknown key",
      bearer(await token(customer, {}, { header: { kid: "unknown" } })),
    ],
    [
      "missing kid",
      bearer(await token(customer, {}, { header: { kid: undefined } })),
    ],
    [
      "wrong issuer",
      bearer(
        await token(
          customer,
          { iss: "https://untrusted.example.invalid" },
          {
            header: { jku: "https://untrusted.example.invalid/keys" },
          },
        ),
      ),
    ],
    ["wrong audience", bearer(await token(customer, { aud: "anon" }))],
    [
      "expired",
      bearer(await token(customer, { iat: now - 120, exp: now - 60 })),
    ],
    ["not yet valid", bearer(await token(customer, { nbf: now + 30 }))],
    ["future issuance", bearer(await token(customer, { iat: now + 30 }))],
    ["missing issuance", bearer(await token(customer, { iat: undefined }))],
    ["invalid issuance", bearer(await token(customer, { iat: "yesterday" }))],
    ["missing expiration", bearer(await token(customer, { exp: undefined }))],
    ["missing subject", bearer(await token(customer, { sub: undefined }))],
    ["invalid subject", bearer(await token(customer, { sub: "not-a-uuid" }))],
    [
      "missing session",
      bearer(await token(customer, { session_id: undefined })),
    ],
    ["invalid session", bearer(await token(customer, { session_id: 123 }))],
    ["anonymous token", bearer(await token(customer, { is_anonymous: true }))],
  ];
  for (const [name, authorization] of variants) {
    await t.test(name, async () => {
      unauthenticated(await api.request("customer", authorization));
    });
  }
  assert.deepEqual(api.lookups, []);
  assert.deepEqual(api.keyRequests, [{ url: jwksUrl, redirect: "error" }]);
});

test("unavailable or redirected key source fails closed", async (t) => {
  for (const jwksMode of [
    "throw",
    "redirect",
    "followed redirect",
    "wrong URL",
    "malformed",
    "invalid matching key",
    "timeout",
  ]) {
    await t.test(jwksMode, async (subtest) => {
      const api = await fixture(subtest, { jwksMode });
      unavailable(
        await api.request("customer", bearer(await token(identities.customer))),
      );
      assert.deepEqual(api.lookups, []);
      assert.deepEqual(api.keyRequests, [{ url: jwksUrl, redirect: "error" }]);
    });
  }
});

test("revoked, missing, mismatched and unavailable session state blocks access", async (t) => {
  const api = await fixture(t);
  const customer = identities.customer;
  unauthenticated(await api.request("customer", bearer(await token(revoked))));
  unauthenticated(
    await api.request(
      "customer",
      bearer(
        await token(customer, {
          session_id: randomUUID(),
        }),
      ),
    ),
  );
  unauthenticated(
    await api.request(
      "customer",
      bearer(
        await token(customer, {
          session_id: identities.partner.sessionId,
        }),
      ),
    ),
  );
  api.stopSessionState();
  unavailable(await api.request("customer", bearer(await token(customer))));
});

test("admin requires current app permission and signed AAL2 on every request", async (t) => {
  const api = await fixture(t);
  const admin = identities.admin;
  const customer = identities.customer;
  unauthenticated(
    await api.request(
      "admin",
      bearer(
        await token(
          admin,
          {
            aal: "aal2",
            role: "admin",
          },
          { signingKey: unrelatedKey },
        ),
      ),
    ),
  );
  denied(
    await api.request(
      "admin",
      bearer(
        await token(customer, {
          aal: "aal2",
          role: "admin",
          app_metadata: { roles: ["admin"] },
        }),
      ),
    ),
  );
  denied(
    await api.request("admin", bearer(await token(customer, { aal: "aal2" }))),
  );
  denied(
    await api.request("admin", bearer(await token(admin, { aal: "aal1" }))),
  );
  denied(
    await api.request("admin", bearer(await token(admin, { aal: ["aal2"] }))),
  );
  denied(await api.request("partner", bearer(await token(customer))));
  const credential = bearer(await token(admin, { aal: "aal2", role: "admin" }));
  const response = await api.request("admin", credential);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { userId: admin.userId });
  api.revokeAdmin();
  denied(await api.request("admin", credential));
});
