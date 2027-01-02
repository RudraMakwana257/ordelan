// The disposable simulator harness, not an operational founder or Partner client.
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import process from "node:process";
import { URL } from "node:url";
import { TextDecoder } from "node:util";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const maxFixtureBytes = 64 * 1024;

async function readPrivateFixture(path) {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    const invalidFile = "Expected a small owner-private assignment fixture file";
    if (
      !info.isFile() ||
      (info.mode & 0o077) !== 0 ||
      info.size > maxFixtureBytes
    )
      throw new Error(invalidFile);

    // Read at most one extra byte to detect growth after the descriptor check.
    const bytes = Buffer.alloc(maxFixtureBytes + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await file.read(
        bytes,
        length,
        bytes.length - length,
        null,
      );
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    if (length > maxFixtureBytes) throw new Error(invalidFile);
    try {
      const text = new TextDecoder("utf-8", {
        fatal: true,
        ignoreBOM: true,
      }).decode(bytes.subarray(0, length));
      return JSON.parse(text);
    } catch {
      throw new Error("Invalid private fixture JSON");
    }
  } finally {
    await file.close();
  }
}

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
  const fixture = await readPrivateFixture(file);
  await assignKnownSyntheticBooking(fixture, bookingId);
}
