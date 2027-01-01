import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import {
  bootstrapNativeBooking,
  NativeBookingBootstrapError,
  reserveNativeBookingGeneration,
  shareNativeBookingBootstrap,
} from "./native-booking-bootstrap.ts";

test("the disposable Customer session is consumed before configuration", async () => {
  const calls = [];
  const result = await bootstrapNativeBooking({
    async read() {
      calls.push("read");
      return "synthetic-session";
    },
    async consume() {
      calls.push("consume");
    },
    async configure(raw, signal) {
      calls.push("configure");
      assert.equal(raw, "synthetic-session");
      assert.equal(signal.aborted, false);
      return { ready: true };
    },
  });
  assert.deepEqual(result, { ready: true });
  assert.deepEqual(calls, ["read", "consume", "configure"]);
});

test("an overlapping bootstrap cannot configure the same one-time session", async () => {
  const enteredConsume = Promise.withResolvers();
  const finishConsume = Promise.withResolvers();
  const configured = [];
  let raw = "synthetic-session";
  let reads = 0;
  let removals = 0;
  const bootstrap = () =>
    bootstrapNativeBooking({
      async read() {
        reads++;
        return raw;
      },
      async consume() {
        removals++;
        enteredConsume.resolve();
        await finishConsume.promise;
        raw = null;
      },
      async configure(value) {
        configured.push(value);
        return value;
      },
    });

  const first = bootstrap();
  await enteredConsume.promise;
  const second = bootstrap();
  const outcomes = Promise.allSettled([first, second]);
  await setImmediate();
  finishConsume.resolve();
  const [original, competing] = await outcomes;

  assert.deepEqual(original, {
    status: "fulfilled",
    value: "synthetic-session",
  });
  assert.equal(competing.status, "rejected");
  assert.equal(competing.reason.stage, "read-session");
  assert.deepEqual(configured, ["synthetic-session"]);
  assert.equal(reads, 1);
  assert.equal(removals, 1);
  await assert.rejects(bootstrap(), { stage: "read-session" });
  assert.equal(reads, 2);
});

test("a late read cannot release a newer bootstrap's session claim", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const staleRead = Promise.withResolvers();
  const newerRead = Promise.withResolvers();
  const stale = bootstrapNativeBooking({
    read: () => staleRead.promise,
    consume: () => assert.fail("expired read consumed the session"),
    configure: () => assert.fail("expired read configured the session"),
  });
  const expired = assert.rejects(stale, { stage: "read-session" });
  t.mock.timers.tick(15_000);
  await expired;

  const newer = bootstrapNativeBooking({
    read: () => newerRead.promise,
    consume: async () => {},
    configure: async (value) => value,
  });
  staleRead.resolve("stale-synthetic-session");
  await setImmediate();
  let competingReads = 0;
  await assert.rejects(
    bootstrapNativeBooking({
      async read() {
        competingReads++;
        return null;
      },
      consume: async () => {},
      configure: async (value) => value,
    }),
    { stage: "read-session" },
  );
  assert.equal(competingReads, 0);
  newerRead.resolve("fresh-synthetic-session");
  assert.equal(await newer, "fresh-synthetic-session");
});

test("a remount joins startup and receives updates from the same connection", async () => {
  const entered = Promise.withResolvers();
  const finishConsume = Promise.withResolvers();
  const originalUpdates = [];
  const remountUpdates = [];
  let reads = 0;
  let removals = 0;
  let configurations = 0;
  const join = shareNativeBookingBootstrap((notify) =>
    bootstrapNativeBooking({
      async read() {
        reads++;
        return "synthetic-session";
      },
      async consume() {
        removals++;
        entered.resolve();
        await finishConsume.promise;
      },
      async configure() {
        configurations++;
        return { status: (value) => notify(value) };
      },
    }),
  );
  const original = join((update) => originalUpdates.push(update));
  await entered.promise;
  original.cancel();
  const remount = join((update) => remountUpdates.push(update));
  finishConsume.resolve();

  const connection = await remount.ready;
  assert.equal(await original.ready, connection);
  connection.status("transport");
  connection.status("replay");
  remount.cancel();
  connection.status("after unmount");
  assert.deepEqual(originalUpdates, []);
  assert.deepEqual(remountUpdates, ["transport", "replay"]);
  assert.deepEqual([reads, removals, configurations], [1, 1, 1]);
});

test("overlapping native bootstraps reserve different generations in one scope", async () => {
  const firstWrite = Promise.withResolvers();
  const allowWrite = Promise.withResolvers();
  const signal = new globalThis.AbortController().signal;
  const saved = new Map();
  const storage = {
    async getItem(key) {
      return saved.get(key) ?? null;
    },
    async setItem(key, value) {
      if (key.endsWith(":same") && !saved.has(key)) {
        firstWrite.resolve();
        await allowWrite.promise;
      }
      saved.set(key, value);
    },
  };
  const first = reserveNativeBookingGeneration(storage, "same", signal);
  await firstWrite.promise;
  const second = reserveNativeBookingGeneration(storage, "same", signal);
  const independent = reserveNativeBookingGeneration(storage, "other", signal);
  await setImmediate();
  const independentGeneration = saved.get("ordelan:ci:key-generation:other");
  allowWrite.resolve();
  assert.equal(independentGeneration, "1");
  assert.deepEqual(await Promise.all([first, second, independent]), [1, 2, 1]);
});

test("an aborted queued reservation skips storage after the preceding write fails", async () => {
  const entered = Promise.withResolvers();
  const firstWrite = Promise.withResolvers();
  const cancelled = new globalThis.AbortController();
  const signal = new globalThis.AbortController().signal;
  let reads = 0;
  let writes = 0;
  const storage = {
    async getItem() {
      reads++;
      return null;
    },
    async setItem() {
      if (++writes === 1) {
        entered.resolve();
        await firstWrite.promise;
      }
    },
  };
  const first = assert.rejects(
    reserveNativeBookingGeneration(storage, "retry", signal),
    /Synthetic storage error/,
  );
  await entered.promise;
  const skipped = assert.rejects(
    reserveNativeBookingGeneration(storage, "retry", cancelled.signal),
    { stage: "configure" },
  );
  const next = reserveNativeBookingGeneration(storage, "retry", signal);
  cancelled.abort();
  firstWrite.reject(new Error("Synthetic storage error"));
  await Promise.all([first, skipped]);
  assert.equal(await next, 1);
  assert.equal(reads, 2);
  assert.equal(writes, 2);
});

test("malformed stored generations cannot reset or advance the counter", async () => {
  const signal = new globalThis.AbortController().signal;
  const corruptValues = [
    "",
    " ",
    "0",
    "01",
    "0x10",
    "1e2",
    "0.99999999999999999",
    "1\n",
    String(Number.MAX_SAFE_INTEGER),
  ];
  const writes = [];
  let saved = null;
  const storage = {
    async getItem() {
      return saved;
    },
    async setItem(_key, value) {
      writes.push(value);
      saved = value;
    },
  };
  for (const value of corruptValues) {
    saved = value;
    await assert.rejects(
      reserveNativeBookingGeneration(storage, "malformed-counter", signal),
      /Invalid fixture request generation/,
      JSON.stringify(value),
    );
    assert.equal(saved, value);
  }
  assert.deepEqual(writes, []);
  saved = String(Number.MAX_SAFE_INTEGER - 1);
  assert.equal(
    await reserveNativeBookingGeneration(storage, "malformed-counter", signal),
    Number.MAX_SAFE_INTEGER,
  );
  assert.deepEqual(writes, [String(Number.MAX_SAFE_INTEGER)]);
});

test(
  "aborting a stalled read releases the scope without a late write",
  { timeout: 1_000 },
  async () => {
    const entered = Promise.withResolvers();
    const stalled = Promise.withResolvers();
    const cancelled = new globalThis.AbortController();
    const signal = new globalThis.AbortController().signal;
    let saved = null;
    let reads = 0;
    const writes = [];
    const storage = {
      async getItem() {
        if (++reads === 1) {
          entered.resolve();
          return stalled.promise;
        }
        return saved;
      },
      async setItem(_key, value) {
        writes.push(value);
        saved = value;
      },
    };
    const first = assert.rejects(
      reserveNativeBookingGeneration(storage, "stalled-read", cancelled.signal),
      { stage: "configure" },
    );
    await entered.promise;
    const next = reserveNativeBookingGeneration(
      storage,
      "stalled-read",
      signal,
    );
    cancelled.abort();
    await first;
    assert.equal(await next, 1);
    stalled.resolve(null);
    await setImmediate();
    assert.equal(
      await reserveNativeBookingGeneration(storage, "stalled-read", signal),
      2,
    );
    assert.deepEqual(writes, ["1", "2"]);
  },
);

test(
  "a cancelled waiter settles promptly while an active write retains ordering",
  { timeout: 1_000 },
  async () => {
    const entered = Promise.withResolvers();
    const allowWrite = Promise.withResolvers();
    const cancelledWriter = new globalThis.AbortController();
    const cancelledWaiter = new globalThis.AbortController();
    const signal = new globalThis.AbortController().signal;
    let saved = null;
    let reads = 0;
    const storage = {
      async getItem() {
        reads++;
        return saved;
      },
      async setItem(_key, value) {
        if (value === "1") {
          entered.resolve();
          await allowWrite.promise;
        }
        saved = value;
      },
    };
    const first = reserveNativeBookingGeneration(
      storage,
      "stalled-write",
      cancelledWriter.signal,
    );
    await entered.promise;
    const skipped = assert.rejects(
      reserveNativeBookingGeneration(
        storage,
        "stalled-write",
        cancelledWaiter.signal,
      ),
      { stage: "configure" },
    );
    const next = reserveNativeBookingGeneration(
      storage,
      "stalled-write",
      signal,
    );
    let waiterSettled = false;
    void skipped.then(() => {
      waiterSettled = true;
    });
    cancelledWriter.abort();
    cancelledWaiter.abort();
    await setImmediate();
    const settledBeforeWrite = waiterSettled;
    const readsBeforeWrite = reads;
    allowWrite.resolve();
    assert.equal(await first, 1);
    await skipped;
    assert.equal(await next, 2);
    assert.equal(settledBeforeWrite, true);
    assert.equal(readsBeforeWrite, 1);
    assert.equal(reads, 2);
  },
);

test("a stalled bootstrap identifies its stage and ignores late resolution", async (t) => {
  for (const stage of ["read-session", "consume-session", "configure"]) {
    await t.test(stage, async (t) => {
      t.mock.timers.enable({ apis: ["setTimeout"] });
      const calls = [];
      const stalled = Promise.withResolvers();
      const enter = Promise.withResolvers();
      let signal;
      const step = async (name, value) => {
        calls.push(name);
        if (stage === name) {
          enter.resolve();
          await stalled.promise;
        }
        return value;
      };
      const outcome = bootstrapNativeBooking({
        read: () => step("read-session", "synthetic-session"),
        consume: () => step("consume-session"),
        configure: (_raw, bootstrapSignal) => {
          signal = bootstrapSignal;
          return step("configure", { ready: true });
        },
      });
      const rejected = assert.rejects(
        outcome,
        (error) =>
          error instanceof NativeBookingBootstrapError &&
          error.stage === stage &&
          error.message === `Test session unavailable (${stage})`,
      );
      await enter.promise;
      t.mock.timers.tick(15_000);
      await rejected;
      if (stage === "consume-session") {
        let competingReads = 0;
        await assert.rejects(
          bootstrapNativeBooking({
            async read() {
              competingReads++;
              return null;
            },
            consume: async () => {},
            configure: async () => {},
          }),
          { stage: "read-session" },
        );
        assert.equal(competingReads, 0);
      }
      stalled.resolve();
      await new Promise((resolve) => globalThis.queueMicrotask(resolve));
      assert.equal(calls.at(-1), stage);
      if (signal) assert.equal(signal.aborted, true);
    });
  }
});

test("cancelling one join leaves a second join with the same listener active", async () => {
  const updates = [];
  const listener = (update) => updates.push(update);
  let starts = 0;
  const join = shareNativeBookingBootstrap(async (report) => {
    starts++;
    return { report };
  });
  const first = join(listener);
  const second = join(listener);
  const connection = await first.ready;
  assert.equal(await second.ready, connection);
  assert.equal(starts, 1);

  first.cancel();
  connection.report("still subscribed");
  second.cancel();
  connection.report("after cancellation");

  assert.deepEqual(updates, ["still subscribed"]);
});
