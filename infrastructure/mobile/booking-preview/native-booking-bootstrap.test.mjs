import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bootstrapNativeBooking,
  NativeBookingBootstrapError,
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
      stalled.resolve();
      await new Promise((resolve) => globalThis.queueMicrotask(resolve));
      assert.equal(calls.at(-1), stage);
      if (signal) assert.equal(signal.aborted, true);
    });
  }
});
