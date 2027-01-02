// Disposable runner only. The founder creates the offer; the installed app accepts it.
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import process from "node:process";
import { URL } from "node:url";
import {
  createFounderOfferJournal,
  publishPrivateFixture,
} from "./founder-offer-journal.mjs";
import { createFounderQueueClient } from "./founder-queue-client.mjs";

const [phase, operatorPath, customerPath, bookingId, output] =
  process.argv.slice(2);
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const jwt = /^[\w-]+\.[\w-]+\.[\w-]+$/;
// The simulator provisioner stores the session inline in AsyncStorage.
const maxSessionBytes = 1024;
const maxFixtureInputBytes = 16 * 1024;
assert.match(bookingId, uuid);
assert.ok(["prepare", "verify", "verify-queue"].includes(phase));
async function privateFixture(path) {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  let contents;
  try {
    const info = await file.stat();
    assert.ok(
      info.isFile() && (info.mode & 0o077) === 0,
      "Expected a regular private fixture file",
    );
    const chunks = [];
    for await (const chunk of file.createReadStream({
      start: 0,
      end: maxFixtureInputBytes,
      autoClose: false,
    })) {
      chunks.push(chunk);
    }
    contents = Buffer.concat(chunks);
  } finally {
    await file.close();
  }
  if (contents.length > maxFixtureInputBytes)
    throw new Error("Private fixture file exceeds 16 KiB");
  try {
    return JSON.parse(contents.toString("utf8"));
  } catch {
    // JSON parse errors can include part of the credential-bearing input.
    throw new Error("Invalid private fixture JSON");
  }
}
const operator = await privateFixture(operatorPath);
const customer = await privateFixture(customerPath);
const origin =
  typeof operator?.origin === "string" ? URL.parse(operator.origin) : null;
assert.ok(
  origin &&
    origin.origin === operator.origin &&
    origin.protocol === "https:" &&
    origin.hostname === "127.0.0.1" &&
    origin.port &&
    customer?.origin === origin.origin,
  "Invalid native Partner fixture origin",
);
assert.ok(
  typeof operator.partnerId === "string" && uuid.test(operator.partnerId),
  "Invalid native Partner fixture partner ID",
);
assert.ok(
  typeof customer.fixture?.serviceId === "string" &&
    uuid.test(customer.fixture.serviceId),
  "Invalid native Partner fixture service ID",
);
for (const token of [operator.founder, operator.partner, customer.bearer]) {
  assert.ok(
    typeof token === "string" && jwt.test(token),
    "Invalid native Partner fixture token",
  );
}
async function call(token, path, status) {
  const response = await globalThis.fetch(origin.origin + path, {
    signal: globalThis.AbortSignal.timeout(10_000),
    method: "GET",
    redirect: "error",
    credentials: "omit",
    headers: {
      Authorization: "Bearer " + token,
    },
  });
  assert.equal(response.status, status);
  return response.json();
}

async function provisionSession(path, session) {
  const content = Buffer.from(JSON.stringify(session));
  assert.ok(
    content.length <= maxSessionBytes,
    "Partner session exceeds the simulator limit",
  );
  try {
    await publishPrivateFixture(path, content);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    const file = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const info = await file.stat();
      assert.ok(
        info.isFile() &&
          (info.mode & 0o077) === 0 &&
          info.size <= maxSessionBytes,
        "Expected an existing private Partner session",
      );
      // Read one extra byte to detect growth after the size check.
      const chunks = [];
      for await (const chunk of file.createReadStream({
        start: 0,
        end: maxSessionBytes,
        autoClose: false,
      })) {
        chunks.push(chunk);
      }
      assert.ok(
        Buffer.concat(chunks).equals(content),
        "Existing Partner session belongs to another offer or fixture",
      );
    } finally {
      await file.close();
    }
  }
}
if (phase === "verify-queue") {
  assert.deepEqual(await createFounderQueueClient(operator).list(), []);
  globalThis.console.log(
    "Signed founder queue no longer lists the assigned test booking.",
  );
} else {
  const ownerPath = "/v1/bookings/" + bookingId;
  const current = await call(customer.bearer, ownerPath, 200);
  assert.equal(current.id, bookingId);
  if (phase === "prepare") {
    assert.equal(current.status, "REQUESTED");
    assert.equal(current.version, 1);
    const queue = createFounderQueueClient(operator);
    const journal = createFounderOfferJournal(
      output + ".founder-offer.json",
      operator,
    );
    const saved = await journal.read();
    const candidates = saved
      ? [queue.restoreSelection(saved)]
      : await queue.list();
    const [request, ...others] = candidates;
    assert.equal(others.length, 0);
    assert.equal(request?.bookingId, bookingId);
    assert.equal(request.bookingVersion, current.version);
    if (!saved) await journal.save(request);
    const created = await queue.offer(request.bookingId);
    assert.equal(created.bookingId, bookingId);
    globalThis.console.log(
      "Signed founder queue offered the same pending test booking.",
    );
    const inbox = await call(operator.partner, "/v1/partners/me/offers", 200);
    assert.ok(Array.isArray(inbox?.offers) && inbox.offers.length === 1);
    const [offer] = inbox.offers;
    assert.ok(
      offer?.id === created.offerId,
      "Partner inbox offer did not match",
    );
    assert.ok(
      offer.bookingId === bookingId,
      "Partner inbox booking did not match the prepared request",
    );
    assert.ok(
      offer.status === "OPEN" &&
        offer.version === 1 &&
        offer.serviceId === customer.fixture.serviceId &&
        offer.expiresAt === request.confirmationDeadline &&
        offer.startAt === request.startAt &&
        offer.endAt === request.endAt,
      "Partner inbox details did not match the prepared offer",
    );
    await provisionSession(output, {
      origin: origin.origin,
      bearer: operator.partner,
      serviceId: customer.fixture.serviceId,
      // The verified offer ID is stable across retries of founder preparation.
      key: created.offerId,
      ...(customer.executionEnabled === true ? { executionEnabled: true } : {}),
    });
  } else {
    assert.equal(current.status, "ASSIGNED");
    assert.equal(current.version, 2);
    const inbox = await call(operator.partner, "/v1/partners/me/offers", 200);
    assert.deepEqual(inbox.offers, []);
    globalThis.console.log(
      "Signed Partner inbox closed and Customer read the same committed test booking.",
    );
  }
}
