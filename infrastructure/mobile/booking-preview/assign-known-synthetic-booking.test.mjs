import assert from "node:assert/strict";
import { test } from "node:test";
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
const openOffer = { id: offerId, bookingId, status: "OPEN", version: 1 };

function responseSequence(created, listed, after = { offers: [] }) {
  const calls = [];
  const responses = [
    [201, created],
    [200, { offers: [listed] }],
    [200, { ...openOffer, status: "ACCEPTED", version: 2 }],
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
