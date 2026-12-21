import assert from "node:assert/strict";
import test from "node:test";
import {
  bookingResponse,
  currentBookingResponse,
  parseAcceptOffer,
  parseCreateOffer,
  partnerOffersResponse,
} from "../dist/booking/staging-booking.wire.js";

const booking = "30000000-0000-4000-8000-000000000001";
const partner = "a0000000-0000-4000-8000-000000000002";
const offer = "40000000-0000-4000-8000-000000000003";
const fails = (callback) =>
  assert.throws(callback, { code: "INVALID_REQUEST" });

test("dispatch parser binds canonical resource IDs and rejects unexpected input", () => {
  assert.deepEqual(
    parseCreateOffer(
      booking,
      { partnerId: partner.toUpperCase(), bookingVersion: 1 },
      "create-1",
    ),
    {
      bookingId: booking,
      partnerId: partner,
      bookingVersion: 1,
      key: "create-1",
    },
  );
  assert.deepEqual(parseAcceptOffer(offer, { offerVersion: 1 }, "accept-1"), {
    offerId: offer,
    offerVersion: 1,
    key: "accept-1",
  });
  for (const version of [0, 1.1, Infinity, 2_147_483_648, "1"]) {
    fails(() => parseAcceptOffer(offer, { offerVersion: version }, "accept-1"));
    fails(() =>
      parseCreateOffer(
        booking,
        { partnerId: partner, bookingVersion: version },
        "create-1",
      ),
    );
  }
  fails(() =>
    parseCreateOffer(
      booking,
      { partnerId: partner, bookingVersion: 1, customer: partner },
      "create-1",
    ),
  );
  fails(() =>
    parseAcceptOffer(
      offer,
      { offerVersion: 1, partnerId: partner },
      "accept-1",
    ),
  );
  fails(() => parseAcceptOffer("invalid", { offerVersion: 1 }, "accept-1"));
  for (const key of ["", "contains space", "x".repeat(129), ["dup", "dup"]]) {
    fails(() => parseAcceptOffer(offer, { offerVersion: 1 }, key));
  }
});

test("only the current owner status schema can describe an assignment", () => {
  assert.deepEqual(bookingResponse.properties.status.enum, ["REQUESTED"]);
  assert.deepEqual(currentBookingResponse.properties.status.enum, [
    "REQUESTED",
    "ASSIGNED",
    "EN_ROUTE",
    "ARRIVED",
    "IN_PROGRESS",
    "AWAITING_CONFIRMATION",
    "COMPLETED",
  ]);
  const offerList = partnerOffersResponse.properties.offers;
  assert.equal(offerList.maxItems, 1);
  assert.deepEqual(offerList.items.required.sort(), [
    "bookingId",
    "endAt",
    "expiresAt",
    "id",
    "serviceId",
    "startAt",
    "status",
    "version",
  ]);
});
