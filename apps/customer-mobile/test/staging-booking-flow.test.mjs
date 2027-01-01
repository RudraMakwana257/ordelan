import assert from "node:assert/strict";
import test from "node:test";
import { executionVersions } from "@ordelan/ui-mobile/execution-preview";
import {
  createStagingBookingClient,
  StagingBookingRejected,
} from "../app/staging-booking-client.ts";
import {
  initialBookingFlow,
  reduceBookingFlow,
} from "../app/staging-booking-flow.ts";
import {
  createBookingRecovery,
  sendRecoverableBooking,
} from "../app/staging-booking-recovery.ts";

const expiresAt = "2030-01-02T04:30:00.000Z";
const quote = { id: "quote-test", version: 2, expiresAt };
const booking = { id: "booking-test", status: "REQUESTED", version: 1 };

function review(loadedQuote = quote) {
  const loading = reduceBookingFlow(initialBookingFlow, { type: "load-quote" });
  return reduceBookingFlow(loading, {
    type: "quote-loaded",
    operation: loading.operation,
    quote: loadedQuote,
  });
}

test("a request cannot be shown as submitted from a tap or timeout", () => {
  const displayed = review();
  const sending = reduceBookingFlow(displayed, {
    type: "send",
    key: "one-request",
    displayed,
  });
  assert.equal(sending.phase, "sending");
  assert.equal(
    reduceBookingFlow(sending, {
      type: "send",
      key: "different-key",
      displayed,
    }),
    sending,
  );
  const uncertain = reduceBookingFlow(sending, {
    type: "send-uncertain",
    operation: sending.operation,
  });
  assert.equal(uncertain.phase, "send-uncertain");
  assert.equal(reduceBookingFlow(uncertain, { type: "reset" }), uncertain);
  const retry = reduceBookingFlow(uncertain, {
    type: "retry-send",
    displayed: uncertain,
  });
  assert.deepEqual(retry.attempt, {
    quote: { id: quote.id, version: quote.version },
    key: "one-request",
  });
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

test("only a current server stale-quote rejection opens a fresh quote", () => {
  // The preview clock can be ahead. A quoted deadline alone must not
  // prevent submission to the server that owns the expiry decision.
  const displayed = review({ ...quote, expiresAt: "2000-01-01T00:00:00.000Z" });
  const sending = reduceBookingFlow(displayed, {
    type: "send",
    key: "original",
    displayed,
  });
  assert.equal(sending.phase, "sending");
  const uncertain = reduceBookingFlow(sending, {
    type: "send-uncertain",
    operation: sending.operation,
  });
  assert.equal(reduceBookingFlow(uncertain, { type: "load-quote" }), uncertain);
  const retry = reduceBookingFlow(uncertain, {
    type: "retry-send",
    displayed: uncertain,
  });
  assert.deepEqual(retry.attempt, sending.attempt);
  assert.equal(
    reduceBookingFlow(retry, {
      type: "quote-stale",
      operation: sending.operation,
    }),
    retry,
  );
  const stale = reduceBookingFlow(retry, {
    type: "quote-stale",
    operation: retry.operation,
  });
  assert.deepEqual(stale, { phase: "quote-stale", operation: retry.operation });
  assert.equal(
    reduceBookingFlow(stale, { type: "load-quote" }).phase,
    "loading-quote",
  );
  assert.equal(
    reduceBookingFlow(stale, { type: "retry-send", displayed: stale }),
    stale,
  );
});

test("an incomplete stale conflict keeps the same key until verified rejection", async () => {
  const quoteId = "30000000-0000-4000-8000-000000000001";
  const attempt = { quote: { id: quoteId, version: 2 }, key: "same-attempt" };
  const responses = [
    { code: "QUOTE_STALE", requestId: "partial-stale" },
    {
      code: "QUOTE_STALE",
      message: "Quote is stale",
      requestId: "verified-stale",
    },
  ];
  const keys = [];
  const client = createStagingBookingClient({
    origin: "https://localhost:55435",
    getAccessToken: async () => "signed.test.session",
    async fetchRequest(_url, init) {
      keys.push(init.headers["Idempotency-Key"]);
      assert.deepEqual(JSON.parse(init.body), { quoteId, quoteVersion: 2 });
      return globalThis.Response.json(
        { error: responses.shift() },
        { status: 409 },
      );
    },
  });
  const values = new Map();
  const recovery = createBookingRecovery(
    {
      getItem: async (key) => values.get(key) ?? null,
      setItem: async (key, value) => {
        values.set(key, value);
      },
      removeItem: async (key) => {
        values.delete(key);
      },
    },
    "issuer:api:stale-quote-fixture",
  );
  const send = (mode) =>
    sendRecoverableBooking(
      recovery,
      attempt,
      mode,
      ({ quote, key }) =>
        client.send({ quoteId: quote.id, quoteVersion: quote.version }, key),
      (error) => error instanceof StagingBookingRejected,
    );
  await assert.rejects(
    send("fresh"),
    (error) => !(error instanceof StagingBookingRejected),
  );
  assert.deepEqual(await recovery.load(), { kind: "retryable", attempt });
  await assert.rejects(
    send("retry"),
    (error) =>
      error instanceof StagingBookingRejected && error.reason === "QUOTE_STALE",
  );
  assert.deepEqual(keys, [attempt.key, attempt.key]);
  assert.deepEqual(await recovery.load(), {
    kind: "rejected",
    key: attempt.key,
  });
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

test("confirmation requires a fresh gesture after the same booking is reread", () => {
  const read = reduceBookingFlow(initialBookingFlow, {
    type: "reopen",
    bookingId: booking.id,
  });
  const awaiting = { ...booking, status: "AWAITING_CONFIRMATION", version: 6 };
  const first = reduceBookingFlow(read, {
    type: "status-read",
    operation: read.operation,
    booking: awaiting,
  });
  const gesture = {
    type: "confirm-completion",
    operation: first.operation,
    bookingId: awaiting.id,
  };
  const checking = reduceBookingFlow(first, gesture);
  assert.equal(checking.phase, "reopening");
  assert.equal(reduceBookingFlow(checking, gesture), checking);

  const reread = reduceBookingFlow(checking, {
    type: "status-read",
    operation: checking.operation,
    booking: { ...awaiting },
  });
  assert.equal(reread.phase, "confirmed");
  assert.equal(reduceBookingFlow(reread, gesture), reread);
  const freshGesture = { ...gesture, operation: reread.operation };
  assert.equal(
    reduceBookingFlow(reread, {
      ...freshGesture,
      bookingId: "another-booking",
    }),
    reread,
  );
  assert.equal(reduceBookingFlow(reread, freshGesture).phase, "reopening");
  const completed = {
    ...reread,
    booking: { ...awaiting, status: "COMPLETED", version: 7 },
  };
  assert.equal(reduceBookingFlow(completed, freshGesture), completed);
});

test("a temporary status failure keeps the verified request until a fresh response or reset", () => {
  const loaded = reduceBookingFlow(initialBookingFlow, {
    type: "reopen",
    bookingId: booking.id,
  });
  const requested = reduceBookingFlow(loaded, {
    type: "status-read",
    operation: loaded.operation,
    booking,
  });
  const checking = reduceBookingFlow(requested, {
    type: "reopen",
    bookingId: booking.id,
  });
  assert.equal(checking.lastVerified, booking);
  const offline = reduceBookingFlow(checking, {
    type: "read-unavailable",
    operation: checking.operation,
    retainLastBooking: true,
  });
  assert.equal(offline.phase, "read-unavailable");
  assert.equal(offline.lastVerified, booking);
  const retry = reduceBookingFlow(offline, {
    type: "reopen",
    bookingId: booking.id,
  });
  assert.equal(retry.lastVerified, booking);
  assert.equal(
    reduceBookingFlow(retry, {
      type: "status-read",
      operation: checking.operation,
      booking: { ...booking, status: "ASSIGNED", version: 2 },
    }),
    retry,
  );
  const confirmed = reduceBookingFlow(retry, {
    type: "status-read",
    operation: retry.operation,
    booking: { ...booking, status: "ASSIGNED", version: 2 },
  });
  assert.equal(confirmed.phase, "confirmed");
  assert.equal(confirmed.lastVerified, undefined);
  const denied = reduceBookingFlow(retry, {
    type: "read-unavailable",
    operation: retry.operation,
  });
  assert.equal(denied.lastVerified, undefined);
  assert.equal(
    reduceBookingFlow(offline, { type: "reset" }).lastVerified,
    undefined,
  );
});

test("send receipts and status responses cannot complete each other's operation", () => {
  const displayed = review();
  const sending = reduceBookingFlow(displayed, {
    type: "send",
    key: "one-request",
    displayed,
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
  const assigned = { ...booking, status: "ASSIGNED", version: 2 };
  const displayed = review();
  const sending = reduceBookingFlow(displayed, {
    type: "send",
    key: "one-request",
    displayed,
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

test("the confirmed booking can refresh into the next execution state without accepting a stale receipt", () => {
  const id = booking.id;
  const reopen = reduceBookingFlow(initialBookingFlow, {
    type: "reopen",
    bookingId: id,
  });
  const assigned = reduceBookingFlow(reopen, {
    type: "status-read",
    operation: reopen.operation,
    booking: { ...booking, status: "ASSIGNED", version: 2 },
  });
  const next = reduceBookingFlow(assigned, { type: "reopen", bookingId: id });
  assert.equal(next.phase, "reopening");
  const completed = { ...booking, status: "COMPLETED", version: 7 };
  assert.equal(
    reduceBookingFlow(next, {
      type: "status-read",
      operation: assigned.operation,
      booking: completed,
    }),
    next,
  );
  const fresh = reduceBookingFlow(next, {
    type: "status-read",
    operation: next.operation,
    booking: completed,
  });
  assert.equal(fresh.phase, "confirmed");
  assert.equal(fresh.booking.status, "COMPLETED");
});

test("every verified execution snapshot survives a temporary read failure but not denial or reset", () => {
  for (const [status, version] of Object.entries(executionVersions)) {
    const previous = {
      ...booking,
      status,
      version,
      startAt: "2030-01-02T04:30:00.000Z",
      endAt: "2030-01-02T05:00:00.000Z",
      pricePaise: "60000",
    };
    const opening = reduceBookingFlow(initialBookingFlow, {
      type: "reopen",
      bookingId: booking.id,
    });
    const verified = reduceBookingFlow(opening, {
      type: "status-read",
      operation: opening.operation,
      booking: previous,
    });
    assert.equal(verified.phase, "confirmed");
    const checking = reduceBookingFlow(verified, {
      type: "reopen",
      bookingId: booking.id,
    });
    assert.equal(checking.phase, "reopening");
    assert.equal(checking.lastVerified, previous);
    const unavailable = reduceBookingFlow(checking, {
      type: "read-unavailable",
      operation: checking.operation,
      retainLastBooking: true,
    });
    assert.equal(unavailable.phase, "read-unavailable");
    assert.equal(unavailable.lastVerified, previous);
    assert.equal(unavailable.booking, undefined);
    const retry = reduceBookingFlow(unavailable, {
      type: "reopen",
      bookingId: booking.id,
    });
    assert.equal(retry.lastVerified, previous);
    assert.equal(
      reduceBookingFlow(retry, {
        type: "status-read",
        operation: checking.operation,
        booking: { ...previous, status: "COMPLETED", version: 7 },
      }),
      retry,
    );
    const fresh = reduceBookingFlow(retry, {
      type: "status-read",
      operation: retry.operation,
      booking: { ...previous, status: "COMPLETED", version: 7 },
    });
    assert.equal(fresh.phase, "confirmed");
    assert.equal(fresh.booking.status, "COMPLETED");
    assert.equal(fresh.lastVerified, undefined);
    const denied = reduceBookingFlow(retry, {
      type: "read-unavailable",
      operation: retry.operation,
    });
    assert.equal(denied.lastVerified, undefined);
    assert.equal(
      reduceBookingFlow(unavailable, { type: "reset" }).lastVerified,
      undefined,
    );
  }
});

test("delayed Send cannot use a replacement quote", () => {
  const oldReview = review();
  const newReview = review({ ...quote, id: "replacement-quote" });
  // A restored flow can reuse the operation number after resetting.
  assert.equal(oldReview.operation, newReview.operation);
  assert.equal(
    reduceBookingFlow(newReview, {
      type: "send",
      key: "delayed-send",
      displayed: oldReview,
    }),
    newReview,
  );
  const newSend = reduceBookingFlow(newReview, {
    type: "send",
    key: "replacement-key",
    displayed: newReview,
  });
  assert.equal(newSend.attempt.quote.id, "replacement-quote");
});

test("delayed Retry cannot use a replacement attempt", () => {
  const replacement = {
    key: "replacement-key",
    quote: { id: "replacement-quote", version: quote.version },
  };
  const olderAttempt = reduceBookingFlow(initialBookingFlow, {
    type: "restore-attempt",
    attempt: { key: "original-key", quote },
  });
  const currentAttempt = reduceBookingFlow(initialBookingFlow, {
    type: "restore-attempt",
    attempt: replacement,
  });
  assert.equal(
    reduceBookingFlow(currentAttempt, {
      type: "retry-send",
      displayed: olderAttempt,
    }),
    currentAttempt,
  );
  const retry = reduceBookingFlow(currentAttempt, {
    type: "retry-send",
    displayed: currentAttempt,
  });
  assert.equal(retry.phase, "sending");
  assert.deepEqual(retry.attempt, replacement);
});

test("a stale status read keeps verified completion visible and read-only", () => {
  const opening = reduceBookingFlow(initialBookingFlow, {
    type: "reopen",
    bookingId: booking.id,
  });
  const completed = { ...booking, status: "COMPLETED", version: 7 };
  const verified = reduceBookingFlow(opening, {
    type: "status-read",
    operation: opening.operation,
    booking: completed,
  });
  const checking = reduceBookingFlow(verified, {
    type: "reopen",
    bookingId: booking.id,
  });
  const stale = reduceBookingFlow(checking, {
    type: "status-read",
    operation: checking.operation,
    booking: { ...booking, status: "AWAITING_CONFIRMATION", version: 6 },
  });
  assert.equal(stale.phase, "read-unavailable");
  assert.equal(stale.lastVerified, completed);
  assert.equal(
    reduceBookingFlow(stale, {
      type: "confirm-completion",
      operation: stale.operation,
      bookingId: booking.id,
    }),
    stale,
  );
  const retry = reduceBookingFlow(stale, {
    type: "reopen",
    bookingId: booking.id,
  });
  const current = reduceBookingFlow(retry, {
    type: "status-read",
    operation: retry.operation,
    booking: completed,
  });
  assert.equal(current.phase, "confirmed");
  assert.equal(current.booking, completed);
});
