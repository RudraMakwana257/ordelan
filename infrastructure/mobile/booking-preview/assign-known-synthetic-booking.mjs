// The disposable simulator harness, not an operational founder or Partner client.
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import process from "node:process";
import { URL } from "node:url";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

function fixtureInstant(value) {
  if (typeof value !== "string") return NaN;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString() === value
    ? timestamp
    : NaN;
}

export async function assignKnownSyntheticBooking(
  { origin, founder, partner, partnerId },
  bookingId,
  fetchRequest = globalThis.fetch,
) {
  assert.match(bookingId, uuid);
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
    const result = await fetchRequest(origin + path, {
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
  const expiresAt = fixtureInstant(offer.expiresAt);
  assert.ok(
    offer.bookingId === bookingId &&
      offer.partnerId === partnerId &&
      offer.status === "OPEN" &&
      offer.version === 1 &&
      Number.isFinite(expiresAt),
    "Created offer did not match the expected synthetic booking and Partner",
  );
  const list = await call(partner, "GET", "/v1/partners/me/offers", 200);
  const listed =
    Array.isArray(list?.offers) && list.offers.length === 1
      ? list.offers[0]
      : undefined;
  assert.ok(
    listed?.id === offer.id &&
      listed.bookingId === bookingId &&
      listed.status === offer.status &&
      listed.version === offer.version &&
      listed.expiresAt === offer.expiresAt,
    "Partner queue did not contain the expected open offer",
  );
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
      accepted.version === 2 &&
      fixtureInstant(accepted.acceptedAt) < expiresAt,
    "Acceptance receipt did not match the synthetic offer or its deadline",
  );
  const after = await call(partner, "GET", "/v1/partners/me/offers", 200);
  assert.ok(
    Array.isArray(after?.offers) && after.offers.length === 0,
    "Partner queue did not contain an empty offers array after acceptance",
  );
}

if (import.meta.main) {
  const [file, bookingId] = process.argv.slice(2);
  assert.equal(process.argv.length, 4);
  assert.match(bookingId, uuid);
  const info = await stat(file);
  assert.ok(info.isFile() && (info.mode & 0o077) === 0);
  const fixture = JSON.parse(await readFile(file, "utf8"));
  await assignKnownSyntheticBooking(fixture, bookingId);
}
