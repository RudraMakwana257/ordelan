import assert from "node:assert/strict";
import console from "node:console";
import test from "node:test";
import {
  bookingResponse,
  currentBookingResponse,
  parseAcceptOffer,
  parseCreateOffer,
  partnerOffersResponse,
} from "../dist/booking/staging-booking.wire.js";
import { DispatchFailure } from "../dist/booking/staging-dispatch.port.js";
import { StagingFounderQueueController } from "../dist/booking/staging-founder-queue.controller.js";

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

test("founder queue correlates an unexpected failure with one request-ID-only log", async (t) => {
  const logError = t.mock.method(console, "error", () => {});
  const offlineFounder = "synthetic-offline-founder";
  const otherFounder = "synthetic-other-founder";
  const controller = new StagingFounderQueueController({
    async list(userId) {
      if (userId === offlineFounder) {
        throw new Error("Synthetic backend diagnostic");
      }
      if (userId === otherFounder) {
        throw new DispatchFailure("FORBIDDEN");
      }
      return { requests: [] };
    },
  });

  const requestId = "synthetic-founder-queue-request";
  await assert.rejects(
    controller.listPendingSyntheticFounderRequests(
      { id: requestId, actor: { userId: offlineFounder } },
      {},
      undefined,
    ),
    (error) => {
      assert.equal(error.getStatus(), 503);
      assert.deepEqual(error.getResponse(), {
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Service is unavailable",
          requestId,
        },
      });
      return true;
    },
  );

  await assert.rejects(
    controller.listPendingSyntheticFounderRequests(
      { id: "synthetic-unauthenticated-request" },
      {},
      undefined,
    ),
    { status: 401 },
  );
  await assert.rejects(
    controller.listPendingSyntheticFounderRequests(
      { id: "synthetic-forbidden-request", actor: { userId: otherFounder } },
      {},
      undefined,
    ),
    { status: 403 },
  );
  assert.deepEqual(
    await controller.listPendingSyntheticFounderRequests(
      {
        id: "synthetic-successful-request",
        actor: { userId: "synthetic-founder" },
      },
      {},
      undefined,
    ),
    { requests: [] },
  );
  assert.deepEqual(
    logError.mock.calls.map((call) => call.arguments),
    [
      [
        JSON.stringify({
          event: "staging_founder_queue_unavailable",
          requestId,
        }),
      ],
    ],
  );
});

test("founder queue correlates a known readiness failure with one request-ID-only log", async (t) => {
  const logError = t.mock.method(console, "error", () => {});
  const controller = new StagingFounderQueueController({
    async list() {
      throw new DispatchFailure("SERVICE_UNAVAILABLE");
    },
  });
  const requestId = "synthetic-founder-readiness-request";
  await assert.rejects(
    controller.listPendingSyntheticFounderRequests(
      { id: requestId, actor: { userId: "synthetic-founder" } },
      {},
      undefined,
    ),
    (error) => {
      assert.equal(error.getStatus(), 503);
      assert.deepEqual(error.getResponse(), {
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Service is unavailable",
          requestId,
        },
      });
      return true;
    },
  );
  assert.deepEqual(
    logError.mock.calls.map((call) => call.arguments),
    [
      [
        JSON.stringify({
          event: "staging_founder_queue_unavailable",
          requestId,
        }),
      ],
    ],
  );
});
