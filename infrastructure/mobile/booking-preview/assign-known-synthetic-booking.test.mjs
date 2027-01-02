import assert from "node:assert/strict";
import { test } from "node:test";
import { URL } from "node:url";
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
