import assert from "node:assert/strict";
import test from "node:test";
import {
  initialBookingFlow,
  reduceBookingFlow,
} from "../app/staging-booking-flow.ts";

const quote = { id: "quote-test", version: 2 };
const booking = { id: "booking-test", status: "REQUESTED" };

function review() {
  const loading = reduceBookingFlow(initialBookingFlow, { type: "load-quote" });
  return reduceBookingFlow(loading, {
    type: "quote-loaded",
    operation: loading.operation,
    quote,
  });
}

test("a request cannot be shown as submitted from a tap or timeout", () => {
  const sending = reduceBookingFlow(review(), {
    type: "send",
    key: "one-request",
  });
  assert.equal(sending.phase, "sending");
  assert.equal(
    reduceBookingFlow(sending, { type: "send", key: "different-key" }),
    sending,
  );
  const uncertain = reduceBookingFlow(sending, {
    type: "send-uncertain",
    operation: sending.operation,
  });
  assert.equal(uncertain.phase, "send-uncertain");
  assert.equal(reduceBookingFlow(uncertain, { type: "reset" }), uncertain);
  const retry = reduceBookingFlow(uncertain, { type: "retry-send" });
  assert.deepEqual(retry.attempt, { quote, key: "one-request" });
  assert.equal(
    reduceBookingFlow(retry, {
      type: "send-receipt",
      operation: sending.operation,
      booking,
    }),
    retry,
  );
  assert.deepEqual(
    reduceBookingFlow(retry, {
      type: "send-receipt",
      operation: retry.operation,
      booking,
    }),
    { phase: "requested", operation: retry.operation, booking },
  );
});

test("reopen accepts only the result matching the requested booking ID", () => {
  const reopening = reduceBookingFlow(initialBookingFlow, {
    type: "reopen",
    bookingId: booking.id.toUpperCase(),
  });
  assert.equal(reopening.phase, "reopening");
  assert.equal(
    reduceBookingFlow(reopening, {
      type: "status-read",
      operation: reopening.operation,
      booking: { ...booking, id: "other" },
    }),
    reopening,
  );
  const offline = reduceBookingFlow(reopening, {
    type: "read-unavailable",
    operation: reopening.operation,
  });
  assert.equal(offline.phase, "read-unavailable");
  assert.equal(
    reduceBookingFlow(offline, { type: "reopen", bookingId: "other" }),
    offline,
  );
  const retry = reduceBookingFlow(offline, {
    type: "reopen",
    bookingId: booking.id,
  });
  assert.equal(
    reduceBookingFlow(retry, {
      type: "status-read",
      operation: retry.operation,
      booking,
    }).phase,
    "requested",
  );
});

test("send receipts and status responses cannot complete each other's operation", () => {
  const sending = reduceBookingFlow(review(), {
    type: "send",
    key: "one-request",
  });
  const reopening = reduceBookingFlow(initialBookingFlow, {
    type: "reopen",
    bookingId: booking.id,
  });
  assert.equal(
    reduceBookingFlow(sending, {
      type: "status-read",
      operation: sending.operation,
      booking,
    }),
    sending,
  );
  assert.equal(
    reduceBookingFlow(reopening, {
      type: "send-receipt",
      operation: reopening.operation,
      booking,
    }),
    reopening,
  );
});

test("a superseded quote does not overwrite the current view", () => {
  const old = reduceBookingFlow(initialBookingFlow, { type: "load-quote" });
  const back = reduceBookingFlow(old, { type: "reset" });
  const next = reduceBookingFlow(back, { type: "load-quote" });
  assert.equal(
    reduceBookingFlow(next, {
      type: "quote-loaded",
      operation: old.operation,
      quote,
    }),
    next,
  );
});

test("confirmation needs a matching fresh status read, never an assigned receipt", () => {
  const assigned = { ...booking, status: "ASSIGNED" };
  const sending = reduceBookingFlow(review(), {
    type: "send",
    key: "one-request",
  });
  assert.equal(
    reduceBookingFlow(sending, {
      type: "send-receipt",
      operation: sending.operation,
      booking: assigned,
    }),
    sending,
  );
  const pending = reduceBookingFlow(sending, {
    type: "send-receipt",
    operation: sending.operation,
    booking,
  });
  assert.equal(pending.phase, "requested");
  const reading = reduceBookingFlow(pending, {
    type: "reopen",
    bookingId: booking.id,
  });
  for (const invalid of [
    { operation: reading.operation - 1, booking: assigned },
    { operation: reading.operation, booking: { ...assigned, id: "other" } },
  ]) {
    assert.equal(
      reduceBookingFlow(reading, { type: "status-read", ...invalid }),
      reading,
    );
  }
  const confirmed = reduceBookingFlow(reading, {
    type: "status-read",
    operation: reading.operation,
    booking: assigned,
  });
  assert.equal(confirmed.phase, "confirmed");
  assert.equal(confirmed.booking.id, booking.id);
});
