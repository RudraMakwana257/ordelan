import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { spawnSync } from "node:child_process";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { fileURLToPath, URL } from "node:url";
import { assignKnownSyntheticBooking } from "./assign-known-synthetic-booking.mjs";

const bookingId = "10000000-0000-4000-8000-000000000001";
const otherBookingId = "10000000-0000-4000-8000-000000000002";
const partnerId = "20000000-0000-4000-8000-000000000001";
const otherPartnerId = "20000000-0000-4000-8000-000000000002";
const offerId = "30000000-0000-4000-8000-000000000001";
const fixture = {
  origin: "https://127.0.0.1:12345",
  founder: "test.founder.session",
  partner: "test.partner.session",
  partnerId,
};
const expiresAt = "2030-01-02T04:00:00.000Z";
const openOffer = {
  id: offerId,
  bookingId,
  status: "OPEN",
  version: 1,
  expiresAt,
};
const acceptance = {
  id: offerId,
  bookingId,
  status: "ACCEPTED",
  version: 2,
  acceptedAt: "2030-01-02T03:59:59.999Z",
};

for (const [name, contents, mode, expected] of [
  ["oversized", " ".repeat(64 * 1024 + 1), 0o600, /small owner-private/],
  ["shared", JSON.stringify(fixture), 0o644, /small owner-private/],
  [
    "malformed JSON",
    "synthetic-secret-marker",
    0o600,
    /Invalid private fixture JSON/,
  ],
  [
    "malformed UTF-8",
    Buffer.from([0xc3, 0x28]),
    0o600,
    /Invalid private fixture JSON/,
  ],
]) {
  test(`CLI rejects ${name} assignment fixtures`, async (t) => {
    const root = await mkdtemp(join(tmpdir(), "ordelan-assignment-input-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const path = join(root, "assignment.json");
    await writeFile(path, contents, { mode });
    await chmod(path, mode);
    const script = fileURLToPath(
      new URL("./assign-known-synthetic-booking.mjs", import.meta.url),
    );
    const result = spawnSync(process.execPath, [script, path, bookingId], {
      encoding: "utf8",
      timeout: 5000,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.match(result.stderr, expected);
    assert.doesNotMatch(result.stderr, /synthetic-secret-marker/);
  });
}

function responseSequence(
  created,
  listed,
  after = { offers: [] },
  accepted = acceptance,
) {
  const calls = [];
  const responses = [
    [201, created],
    [200, { offers: [listed] }],
    [200, accepted],
    [200, after],
  ];
  return {
    calls,
    async request(url, options) {
      calls.push([options.method, new URL(url).pathname]);
      const [status, body] = responses.shift();
      return globalThis.Response.json(body, { status });
    },
  };
}

test("accepts the verified synthetic offer and sees an empty Partner queue", async () => {
  const api = responseSequence({ ...openOffer, partnerId }, openOffer);
  await assignKnownSyntheticBooking(fixture, bookingId, api.request);
  assert.deepEqual(api.calls, [
    ["POST", `/v1/admin/bookings/${bookingId}/offers`],
    ["GET", "/v1/partners/me/offers"],
    ["POST", `/v1/offers/${offerId}/accept`],
    ["GET", "/v1/partners/me/offers"],
  ]);
});

for (const [description, after] of [
  ["an empty string", { offers: "" }],
  ["an array-like object", { offers: { length: 0 } }],
  ["a missing offers field", {}],
  ["a null response", null],
  ["an offer remaining in the queue", { offers: [openOffer] }],
]) {
  test(`rejects ${description} after accepting the synthetic offer`, async () => {
    const api = responseSequence({ ...openOffer, partnerId }, openOffer, after);
    await assert.rejects(
      assignKnownSyntheticBooking(fixture, bookingId, api.request),
      /Partner queue did not contain an empty offers array after acceptance/,
    );
    assert.deepEqual(
      api.calls.map(([method]) => method),
      ["POST", "GET", "POST", "GET"],
    );
  });
}

test("stops when the created offer names a different Partner", async () => {
  const api = responseSequence(
    { ...openOffer, partnerId: otherPartnerId },
    openOffer,
  );
  await assert.rejects(
    assignKnownSyntheticBooking(fixture, bookingId, api.request),
    /Created offer did not match/,
  );
  assert.equal(api.calls.length, 1);
});

for (const [field, value] of [
  ["bookingId", otherBookingId],
  ["status", "ACCEPTED"],
  ["version", 2],
  ["expiresAt", "2030-01-02T04:00:01.000Z"],
]) {
  test(`does not accept when the listed offer has a different ${field}`, async () => {
    const api = responseSequence(
      { ...openOffer, partnerId },
      { ...openOffer, [field]: value },
    );
    await assert.rejects(
      assignKnownSyntheticBooking(fixture, bookingId, api.request),
      /Partner queue did not contain the expected open offer/,
    );
    assert.deepEqual(
      api.calls.map(([method]) => method),
      ["POST", "GET"],
    );
  });
}

test("does not read the Partner inbox when the created deadline is invalid", async () => {
  const api = responseSequence(
    { ...openOffer, partnerId, expiresAt: "2030-02-30T04:00:00.000Z" },
    openOffer,
  );
  await assert.rejects(
    assignKnownSyntheticBooking(fixture, bookingId, api.request),
    /Created offer did not match/,
  );
  assert.equal(api.calls.length, 1);
});

for (const acceptedAt of [undefined, expiresAt, "2030-01-02T04:00:00.001Z"]) {
  test(`rejects a receipt with acceptance timestamp ${acceptedAt}`, async () => {
    const api = responseSequence(
      { ...openOffer, partnerId },
      openOffer,
      { offers: [] },
      { ...acceptance, acceptedAt },
    );
    await assert.rejects(
      assignKnownSyntheticBooking(fixture, bookingId, api.request),
      /Acceptance receipt did not match/,
    );
    assert.deepEqual(
      api.calls.map(([method]) => method),
      ["POST", "GET", "POST"],
    );
  });
}
