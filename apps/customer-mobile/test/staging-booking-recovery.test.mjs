import assert from "node:assert/strict";
import test from "node:test";
import {
  createBookingRecovery,
  sendRecoverableBooking,
} from "../app/staging-booking-recovery.ts";
import {
  initialBookingFlow,
  reduceBookingFlow,
} from "../app/staging-booking-flow.ts";

const attempt = {
  quote: { id: "30000000-0000-4000-8000-000000000001", version: 1 },
  key: "one-request",
};
const booking = {
  id: "40000000-0000-4000-8000-000000000001",
  status: "REQUESTED",
};
const notDefinitive = () => false;

function deviceStorage() {
  const data = new Map();
  return {
    async getItem(k) {
      return data.get(k) ?? null;
    },
    async setItem(k, v) {
      data.set(k, v);
    },
    async removeItem(k) {
      data.delete(k);
    },
  };
}

test("after response loss and a new preview mount, replay keeps the original key and quote", async () => {
  const storage = deviceStorage();
  const original = createBookingRecovery(storage, "issuer:api:customer-1");
  let creates = 0;
  const requests = new Map();
  async function syntheticServer(input) {
    if (!requests.has(input.key)) {
      assert.deepEqual(await original.load(), { kind: "pending", attempt });
      requests.set(input.key, booking);
      creates += 1;
      throw new Error("response lost after commit");
    }
    return requests.get(input.key);
  }
  await assert.rejects(
    sendRecoverableBooking(original, attempt, syntheticServer, notDefinitive),
    /response lost/,
  );
  const remounted = createBookingRecovery(storage, "issuer:api:customer-1");
  const loaded = await remounted.load();
  assert.equal(loaded.kind, "pending");
  assert.equal(
    await createBookingRecovery(storage, "issuer:api:customer-2").load(),
    null,
  );
  const restored = reduceBookingFlow(initialBookingFlow, {
    type: "restore-attempt",
    attempt: loaded.attempt,
  });
  assert.equal(restored.phase, "send-uncertain");
  assert.equal(reduceBookingFlow(restored, { type: "load-quote" }), restored);
  assert.deepEqual(
    await sendRecoverableBooking(
      remounted,
      restored.attempt,
      syntheticServer,
      notDefinitive,
    ),
    booking,
  );
  assert.equal(creates, 1);
  assert.deepEqual(await remounted.load(), {
    kind: "receipt",
    bookingId: booking.id,
  });
});

test("without a persisted intent, no network send is permitted", async () => {
  const storage = deviceStorage();
  storage.setItem = async () => {
    throw new Error("disk denied");
  };
  const recovery = createBookingRecovery(storage, "issuer:api:customer-1");
  await assert.rejects(
    sendRecoverableBooking(
      recovery,
      attempt,
      () => assert.fail("network called"),
      notDefinitive,
    ),
    /disk denied/,
  );
});

test("if writing the receipt fails after the server responds, retain the original attempt", async () => {
  const storage = deviceStorage();
  const set = storage.setItem;
  storage.setItem = async (key, value) => {
    if (JSON.parse(value).kind === "receipt") throw new Error("disk denied");
    await set(key, value);
  };
  const recovery = createBookingRecovery(storage, "issuer:api:customer-1");
  await assert.rejects(
    sendRecoverableBooking(
      recovery,
      attempt,
      async () => booking,
      notDefinitive,
    ),
    /disk denied/,
  );
  assert.deepEqual(await recovery.load(), { kind: "pending", attempt });
});
