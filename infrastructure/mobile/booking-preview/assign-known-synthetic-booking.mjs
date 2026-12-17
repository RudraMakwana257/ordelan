// The disposable simulator harness, not an operational founder or Partner client.
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import process from "node:process";
import { URL } from "node:url";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const [file, bookingId] = process.argv.slice(2);
assert.equal(process.argv.length, 4);
assert.match(bookingId, uuid);
const info = await stat(file);
assert.ok(info.isFile() && (info.mode & 0o077) === 0);
const { origin, founder, partner, partnerId } = JSON.parse(
  await readFile(file, "utf8"),
);
const url = new URL(origin);
assert.equal(url.origin, origin);
assert.equal(url.protocol, "https:");
assert.equal(url.hostname, "127.0.0.1");
assert.ok(url.port && !url.search && !url.hash);
assert.match(partnerId, uuid);
for (const token of [founder, partner]) {
  assert.ok(
    typeof token === "string" && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(token),
    "Invalid synthetic session",
  );
}

async function call(token, method, path, expected, payload, key) {
  const result = await globalThis.fetch(origin + path, {
    method,
    redirect: "error",
    credentials: "omit",
    headers: {
      Authorization: "Bearer " + token,
      ...(payload
        ? { "Content-Type": "application/json", "Idempotency-Key": key }
        : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
    signal: globalThis.AbortSignal.timeout(10_000),
  });
  assert.equal(result.status, expected);
  return result.json();
}

const offer = await call(
  founder,
  "POST",
  "/v1/admin/bookings/" + bookingId + "/offers",
  201,
  { partnerId, bookingVersion: 1 },
  "simulator-offer",
);
assert.match(offer.id, uuid);
assert.ok(
  offer.bookingId === bookingId &&
    offer.status === "OPEN" &&
    offer.version === 1,
);
const list = await call(partner, "GET", "/v1/partners/me/offers", 200);
assert.ok(list.offers.length === 1 && list.offers[0].id === offer.id);
const accepted = await call(
  partner,
  "POST",
  "/v1/offers/" + offer.id + "/accept",
  200,
  { offerVersion: 1 },
  "simulator-accept",
);
assert.ok(
  accepted.id === offer.id &&
    accepted.bookingId === bookingId &&
    accepted.status === "ACCEPTED" &&
    accepted.version === 2,
);
const after = await call(partner, "GET", "/v1/partners/me/offers", 200);
assert.equal(after.offers.length, 0);
