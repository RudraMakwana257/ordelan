import assert from "node:assert/strict";
import test from "node:test";
import { IsolatedStagingDispatch } from "../dist/booking/isolated-staging-dispatch.js";

const booking = {
  bookingId: "booking",
  slotId: "slot",
  guardId: "guard",
  version: 1,
  status: "REQUESTED",
  cutoff: new Date("2030-01-01T10:00:00Z"),
};
const offer = {
  id: "offer",
  bookingId: "booking",
  partnerId: "partner",
  version: 1,
  status: "OPEN",
  expiresAt: new Date("2030-01-01T09:59:45Z"),
};
const initial = new Date("2030-01-01T09:59:40Z");
const accepted = {
  id: "offer",
  bookingId: "booking",
  version: 2,
  status: "ACCEPTED",
  acceptedAt: initial.toISOString(),
};
const created = {
  id: "offer",
  bookingId: "booking",
  partnerId: "partner",
  version: 1,
  status: "OPEN",
  expiresAt: offer.expiresAt.toISOString(),
};

function fixture(overrides = {}) {
  const trace = [];
  const shots = [];
  const tx = {
    async claimOffer(claim) {
      trace.push("claimOffer");
      shots.push(claim);
      return null;
    },
    async claimAccept(claim) {
      trace.push("claimAccept");
      shots.push(claim);
      return null;
    },
    async lockBooking(id, slot) {
      trace.push("lockBooking");
      assert.deepEqual([id, slot], ["booking", "slot"]);
      return booking;
    },
    async lockOffer(id, partnerId, slot) {
      trace.push("lockOffer");
      assert.deepEqual([id, partnerId, slot], ["offer", "partner", "slot"]);
      return { booking, offer };
    },
    async now() {
      trace.push("now");
      return initial;
    },
    async createOffer() {
      trace.push("create");
      return created;
    },
    async acceptOffer(_command, _offer, _booking, now) {
      trace.push("commit");
      assert.equal(now, initial);
      return accepted;
    },
    ...overrides,
  };
  const dispatch = new IsolatedStagingDispatch(
    {
      async transaction(work) {
        return work(tx);
      },
      async listOpen(partnerId, slotId) {
        trace.push("listOpen");
        assert.deepEqual([partnerId, slotId], ["partner", "slot"]);
        return [];
      },
    },
    { adminId: "admin", partnerId: "partner", slotId: "slot" },
  );
  return { dispatch, trace, shots };
}
const offerInput = {
  bookingId: "booking",
  partnerId: "partner",
  bookingVersion: 1,
  key: "same",
};
const acceptInput = { offerId: "offer", offerVersion: 1, key: "same" };

test("only fixture actors can act; time is read after the shared lock", async () => {
  const { dispatch, trace, shots } = fixture();
  await assert.rejects(dispatch.offer("other", offerInput), {
    code: "FORBIDDEN",
  });
  await assert.rejects(dispatch.accept("other", acceptInput), {
    code: "NOT_FOUND",
  });
  assert.deepEqual(trace, []);
  assert.deepEqual(await dispatch.offer("admin", offerInput), created);
  assert.deepEqual(await dispatch.list("partner"), { offers: [] });
  assert.deepEqual(await dispatch.accept("partner", acceptInput), accepted);
  assert.deepEqual(trace, [
    "claimOffer",
    "lockBooking",
    "now",
    "create",
    "listOpen",
    "claimAccept",
    "lockOffer",
    "now",
    "commit",
  ]);
  assert.equal(shots[0].key, shots[1].key);
  assert.notEqual(shots[0].hash, shots[1].hash);
});

test("if acceptance waits through expiry it cannot write an assignment", async () => {
  const { dispatch, trace } = fixture({
    async now() {
      trace.push("now");
      return offer.expiresAt;
    },
  });
  await assert.rejects(dispatch.accept("partner", acceptInput), {
    code: "OFFER_CONFLICT",
  });
  assert.deepEqual(trace, ["claimAccept", "lockOffer", "now"]);
});

test("a saved acceptance receipt is returned without any further assignment work", async () => {
  const { dispatch, trace } = fixture({
    async claimAccept() {
      trace.push("replay");
      return accepted;
    },
  });
  assert.deepEqual(await dispatch.accept("partner", acceptInput), accepted);
  assert.deepEqual(trace, ["replay"]);
});
