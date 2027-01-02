import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers";
import {
  BookingPreparationStorageBlocked,
  BookingRecoveryOccupied,
  BookingRejectionStorageBlocked,
  createBookingRecovery,
  preferredReopenId,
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
      assert.deepEqual(await original.load(), { kind: "locked", attempt });
      requests.set(input.key, booking);
      creates += 1;
      throw new Error("response lost after commit");
    }
    return requests.get(input.key);
  }
  await assert.rejects(
    sendRecoverableBooking(
      original,
      attempt,
      "fresh",
      syntheticServer,
      notDefinitive,
    ),
    /response lost/,
  );
  const remounted = createBookingRecovery(storage, "issuer:api:customer-1");
  const loaded = await remounted.load();
  assert.equal(loaded.kind, "retryable");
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
      "retry",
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

test("changes to a caller's attempt cannot alter the saved send or replay", async () => {
  const storage = deviceStorage();
  const { setItem } = storage;
  const savedLock = Promise.withResolvers();
  const finishWrite = Promise.withResolvers();
  storage.setItem = async (key, value) => {
    await setItem(key, value);
    if (JSON.parse(value).kind === "locked") {
      savedLock.resolve();
      await finishWrite.promise;
    }
  };

  const recovery = createBookingRecovery(storage, "scope");
  const input = { key: attempt.key, quote: { ...attempt.quote } };
  const requests = [];
  const sending = sendRecoverableBooking(
    recovery,
    input,
    "fresh",
    async ({ key, quote }) => {
      requests.push({ key, quote: { ...quote } });
      throw new Error("synthetic response lost");
    },
    notDefinitive,
  );
  const rejected = assert.rejects(sending, /synthetic response lost/);
  await savedLock.promise;
  input.key = "different-key";
  input.quote.id = "30000000-0000-4000-8000-000000000002";
  input.quote.version = 2;
  finishWrite.resolve();
  await rejected;

  const stored = await recovery.load();
  assert.deepEqual(requests, [attempt]);
  assert.deepEqual(stored, { kind: "retryable", attempt });
  assert.deepEqual(
    await sendRecoverableBooking(
      recovery,
      stored.attempt,
      "retry",
      async (replay) => {
        assert.deepEqual(replay, attempt);
        return booking;
      },
      notDefinitive,
    ),
    booking,
  );
});

test("storage failures before sending require a reload and never call the server", async (t) => {
  for (const phase of ["load", "write", "after-write"]) {
    await t.test(phase, async () => {
      const storage = deviceStorage();
      const { getItem, setItem } = storage;
      const cause = new Error("disk denied");
      if (phase === "load") {
        storage.getItem = async () => {
          throw cause;
        };
      } else {
        storage.setItem = async (key, value) => {
          if (phase === "after-write") await setItem(key, value);
          throw cause;
        };
      }

      const recovery = createBookingRecovery(storage, "issuer:api:customer-1");
      await assert.rejects(
        sendRecoverableBooking(
          recovery,
          attempt,
          "fresh",
          () => assert.fail("network called"),
          notDefinitive,
        ),
        (error) =>
          error instanceof BookingPreparationStorageBlocked &&
          error.cause === cause,
      );
      storage.getItem = getItem;
      storage.setItem = setItem;
      assert.deepEqual(
        await recovery.load(),
        phase === "after-write" ? { kind: "locked", attempt } : null,
      );
    });
  }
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
      "fresh",
      async () => booking,
      notDefinitive,
    ),
    /disk denied/,
  );
  assert.deepEqual(await recovery.load(), { kind: "retryable", attempt });
});

test("a receipt that was saved before a storage error cannot become retryable", async (t) => {
  for (const canRead of [true, false]) {
    await t.test(
      canRead ? "receipt readable" : "receipt read fails",
      async () => {
        const storage = deviceStorage();
        const { getItem, setItem } = storage;
        const writes = [];
        storage.setItem = async (key, value) => {
          const record = JSON.parse(value);
          writes.push(record.kind);
          await setItem(key, value);
          if (record.kind === "receipt") {
            if (!canRead)
              storage.getItem = async () => {
                throw new Error("receipt read temporarily unavailable");
              };
            throw new Error("receipt acknowledgment lost");
          }
        };
        const recovery = createBookingRecovery(storage, "scope");
        const response = sendRecoverableBooking(
          recovery,
          attempt,
          "fresh",
          async () => booking,
          notDefinitive,
        );
        if (canRead) assert.deepEqual(await response, booking);
        else await assert.rejects(response, BookingRecoveryOccupied);
        storage.getItem = getItem;
        assert.deepEqual(writes, ["locked", "receipt"]);
        assert.deepEqual(await createBookingRecovery(storage, "scope").load(), {
          kind: "receipt",
          bookingId: booking.id,
        });
      },
    );
  }
});

test("same-scope mounts cannot replace or clear an unacknowledged attempt", async () => {
  const storage = deviceStorage();
  const first = createBookingRecovery(storage, "issuer:api:customer-1");
  const second = createBookingRecovery(storage, "issuer:api:customer-1");
  const other = {
    key: "competing-key",
    quote: { ...attempt.quote, version: 2 },
  };
  let start;
  let fail;
  const entered = new Promise((resolve) => {
    start = resolve;
  });
  const response = new Promise((_resolve, reject) => {
    fail = reject;
  });
  const sending = sendRecoverableBooking(
    first,
    attempt,
    "fresh",
    () => {
      start();
      return response;
    },
    notDefinitive,
  );
  const firstCheck = assert.rejects(sending, /committed response lost/);
  await entered;
  const secondCheck = assert.rejects(
    sendRecoverableBooking(
      second,
      other,
      "fresh",
      () => assert.fail("different attempt reached the server"),
      () => true,
    ),
    /Another request or receipt/,
  );
  fail(new Error("committed response lost"));
  await Promise.all([firstCheck, secondCheck]);
  assert.deepEqual(await second.load(), { kind: "retryable", attempt });
  await sendRecoverableBooking(
    second,
    attempt,
    "retry",
    async () => booking,
    notDefinitive,
  );
  await assert.rejects(
    sendRecoverableBooking(
      first,
      other,
      "fresh",
      () => assert.fail("receipt overwritten"),
      () => true,
    ),
    /Another request or receipt/,
  );
  assert.deepEqual(await first.load(), {
    kind: "receipt",
    bookingId: booking.id,
  });
});

test("an explicit reopen ID wins over a stored settled receipt", () => {
  assert.equal(preferredReopenId("EXPLICIT-ID", booking.id), "explicit-id");
  assert.equal(preferredReopenId(undefined, booking.id), booking.id);
});

test("a terminal rejection cannot be retried by a stale mount or resurrected as a fresh send", async () => {
  const storage = deviceStorage();
  const first = createBookingRecovery(storage, "scope");
  const second = createBookingRecovery(storage, "scope");
  await assert.rejects(
    sendRecoverableBooking(
      first,
      attempt,
      "fresh",
      async () => {
        throw new Error("connection lost");
      },
      notDefinitive,
    ),
    /connection lost/,
  );
  await assert.rejects(
    sendRecoverableBooking(
      first,
      attempt,
      "retry",
      async () => {
        throw new Error("admission full");
      },
      () => true,
    ),
    /admission full/,
  );
  assert.deepEqual(await second.load(), { kind: "rejected", key: attempt.key });
  for (const mode of ["retry", "fresh"]) {
    await assert.rejects(
      sendRecoverableBooking(
        second,
        attempt,
        mode,
        async () => assert.fail("retired key was retried"),
        notDefinitive,
      ),
      /Another request or receipt/,
    );
  }
  assert.equal(
    await sendRecoverableBooking(
      second,
      { ...attempt, key: "new-intent" },
      "fresh",
      async () => booking,
      notDefinitive,
    ),
    booking,
  );
});

test("a failed rejection write still revokes retry authority in the active app", async () => {
  const storage = deviceStorage();
  const set = storage.setItem;
  let allowRejection = false;
  storage.setItem = async (key, value) => {
    if (JSON.parse(value).kind === "rejected" && !allowRejection)
      throw new Error("storage temporarily unavailable");
    await set(key, value);
  };
  const first = createBookingRecovery(storage, "scope");
  const second = createBookingRecovery(storage, "scope");
  const noSend = async () => assert.fail("unexpected request");
  await assert.rejects(
    sendRecoverableBooking(
      first,
      attempt,
      "fresh",
      async () => {
        throw new Error("admission full");
      },
      () => true,
    ),
    (error) =>
      error instanceof BookingRejectionStorageBlocked &&
      error.cause?.message === "admission full" &&
      error.storageError?.message === "storage temporarily unavailable",
  );
  await assert.rejects(
    sendRecoverableBooking(second, attempt, "retry", noSend, notDefinitive),
    /Another request or receipt/,
  );
  const next = { ...attempt, key: "new-intent" };
  await assert.rejects(
    sendRecoverableBooking(second, next, "fresh", noSend, notDefinitive),
    (error) =>
      error instanceof BookingPreparationStorageBlocked &&
      error.cause?.message === "storage temporarily unavailable",
  );
  allowRejection = true;
  await second.exclusive(() => second.finishRejection());
  const remounted = createBookingRecovery(storage, "scope");
  assert.deepEqual(await remounted.load(), {
    kind: "rejected",
    key: attempt.key,
  });
  assert.equal(
    await sendRecoverableBooking(
      second,
      next,
      "fresh",
      async () => booking,
      notDefinitive,
    ),
    booking,
  );
});

test("simultaneous fresh sends serialize before either mount reads an empty slot", async () => {
  const storage = deviceStorage();
  const get = storage.getItem;
  let release;
  const blocked = new Promise((resolve) => {
    release = resolve;
  });
  let reads = 0;
  storage.getItem = async (key) => {
    if (++reads === 1) await blocked;
    return get(key);
  };
  const first = createBookingRecovery(storage, "scope");
  const second = createBookingRecovery(storage, "scope");
  const sending = sendRecoverableBooking(
    first,
    attempt,
    "fresh",
    async () => booking,
    notDefinitive,
  );
  const competing = assert.rejects(
    sendRecoverableBooking(
      second,
      { ...attempt, key: "competing" },
      "fresh",
      async () => assert.fail("second mount sent"),
      notDefinitive,
    ),
    /Another request or receipt/,
  );
  await new Promise(setImmediate);
  const readsWhileBlocked = reads;
  release();
  await Promise.all([sending, competing]);
  assert.equal(readsWhileBlocked, 1);
});

test("rejection retirement never depends on a second storage read", async () => {
  const storage = deviceStorage();
  const get = storage.getItem;
  let failReads = false;
  storage.getItem = async (key) => {
    if (failReads) throw new Error("unexpected post-response read");
    return get(key);
  };
  const recovery = createBookingRecovery(storage, "scope");
  const rejection = new Error("admission full");
  await assert.rejects(
    sendRecoverableBooking(
      recovery,
      attempt,
      "fresh",
      async () => {
        failReads = true;
        throw rejection;
      },
      () => true,
    ),
    (error) => error === rejection,
  );
  failReads = false;
  assert.deepEqual(await recovery.load(), {
    kind: "rejected",
    key: attempt.key,
  });
});

test("a rejection write failure cannot resurrect a POST after process loss", async () => {
  const disk = new Map();
  const freshRuntime = () => ({
    async getItem(key) {
      return disk.get(key) ?? null;
    },
    async setItem(key, raw) {
      if (JSON.parse(raw).kind === "rejected") throw new Error("disk denied");
      disk.set(key, raw);
    },
  });
  const first = createBookingRecovery(freshRuntime(), "scope");
  await assert.rejects(
    sendRecoverableBooking(
      first,
      attempt,
      "fresh",
      async () => {
        throw new Error("admission full");
      },
      () => true,
    ),
    BookingRejectionStorageBlocked,
  );

  const afterExit = createBookingRecovery(freshRuntime(), "scope");
  assert.deepEqual(await afterExit.load(), { kind: "locked", attempt });
  for (const [mode, proposed] of [
    ["retry", attempt],
    ["fresh", { ...attempt, key: "another" }],
  ]) {
    await assert.rejects(
      sendRecoverableBooking(
        afterExit,
        proposed,
        mode,
        async () => {
          assert.fail("an unresolved request reached the server");
        },
        notDefinitive,
      ),
      /Another request or receipt/,
    );
  }
});

test("an interrupted retry revokes the previously stored retry permission", async () => {
  const storage = deviceStorage();
  const first = createBookingRecovery(storage, "scope");
  await assert.rejects(
    sendRecoverableBooking(
      first,
      attempt,
      "fresh",
      async () => {
        throw new Error("response lost");
      },
      notDefinitive,
    ),
    /response lost/,
  );
  assert.equal((await first.load()).kind, "retryable");
  await sendRecoverableBooking(
    first,
    attempt,
    "retry",
    async () => {
      const reopened = createBookingRecovery({ ...storage }, "scope");
      assert.deepEqual(await reopened.load(), { kind: "locked", attempt });
      await assert.rejects(
        sendRecoverableBooking(
          reopened,
          attempt,
          "retry",
          async () => {
            assert.fail("interrupted retry was replayed");
          },
          notDefinitive,
        ),
        /Another request or receipt/,
      );
      return booking;
    },
    notDefinitive,
  );
});
