// Disposable runner only. The founder creates the offer; the installed app accepts it.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, stat, writeFile } from "node:fs/promises";
import process from "node:process";
import { URL } from "node:url";
import { createFounderOfferJournal } from "./founder-offer-journal.mjs";
import { createFounderQueueClient } from "./founder-queue-client.mjs";

const [phase, operatorPath, customerPath, bookingId, output] =
  process.argv.slice(2);
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const jwt = /^[\w-]+\.[\w-]+\.[\w-]+$/;
assert.match(bookingId, uuid);
assert.ok(["prepare", "verify"].includes(phase));
async function privateFixture(path) {
  const info = await stat(path);
  assert.ok(info.isFile() && (info.mode & 0o077) === 0);
  return JSON.parse(await readFile(path, "utf8"));
}
const operator = await privateFixture(operatorPath);
const customer = await privateFixture(customerPath);
const origin = new URL(operator.origin);
assert.ok(
  origin.origin === operator.origin &&
    origin.protocol === "https:" &&
    origin.hostname === "127.0.0.1" &&
    origin.port &&
    customer.origin === origin.origin,
);
assert.match(operator.partnerId, uuid);
assert.match(customer.fixture.serviceId, uuid);
for (const token of [operator.founder, operator.partner, customer.bearer]) {
  assert.match(token, jwt);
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
  assert.deepEqual(await queue.list(), []);
  globalThis.console.log(
    "Signed founder queue offered the same pending test booking.",
  );
  const inbox = await call(operator.partner, "/v1/partners/me/offers", 200);
  assert.equal(inbox.offers.length, 1);
  assert.equal(inbox.offers[0].id, created.offerId);
  await writeFile(
    output,
    JSON.stringify({
      origin: origin.origin,
      bearer: operator.partner,
      serviceId: customer.fixture.serviceId,
      key: randomUUID(),
    }),
    { flag: "wx", mode: 0o600 },
  );
} else {
  assert.equal(current.status, "ASSIGNED");
  assert.equal(current.version, 2);
  const inbox = await call(operator.partner, "/v1/partners/me/offers", 200);
  assert.deepEqual(inbox.offers, []);
  globalThis.console.log(
    "Signed Partner inbox closed and Customer read the same committed test booking.",
  );
}
