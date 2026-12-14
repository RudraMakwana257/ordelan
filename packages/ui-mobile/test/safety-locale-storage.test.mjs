import assert from "node:assert/strict";
import test from "node:test";
import { createSafetyLocaleStorage } from "../src/safety-locale-storage.ts";

function harness() {
  const restored = [];
  const selected = [];
  const unavailable = [];
  const warnings = [];
  const controller = createSafetyLocaleStorage({
    restoreLocale: (value) => restored.push(value),
    selectLocale: (value) => selected.push(value),
    reportSaveUnavailable: (value) => unavailable.push(value),
    warn: (operation) => warnings.push(operation),
  });
  return { controller, restored, selected, unavailable, warnings };
}

test("late and cancelled restores cannot replace the current language", async () => {
  const { controller, restored, selected } = harness();
  const cancelledRead = Promise.withResolvers();
  const lateRead = Promise.withResolvers();
  const cancelled = controller.restore({
    getItem: () => cancelledRead.promise,
  });
  cancelled.cancel();
  const pending = controller.restore({ getItem: () => lateRead.promise });
  await controller.select({ async setItem() {} }, "gu");
  cancelledRead.resolve("hi");
  lateRead.resolve("en");
  await Promise.all([cancelled.done, pending.done]);

  assert.deepEqual(selected, ["gu"]);
  assert.deepEqual(restored, []);
});

test("save failures don't disrupt selection or overwrite the latest warning", async () => {
  const { controller, selected, unavailable, warnings } = harness();
  const first = Promise.withResolvers();
  const calls = [];
  const storage = {
    setItem(key, value) {
      assert.equal(key, "ordelan.safety.locale");
      calls.push(value);
      if (calls.length === 1) return first.promise;
      if (calls.length === 2) return Promise.reject(new Error("test failure"));
      return Promise.resolve();
    },
  };

  const oldWrite = controller.select(storage, "hi");
  const newWrite = controller.select(storage, "gu");
  assert.deepEqual(selected, ["hi", "gu"]);
  await Promise.resolve();
  assert.deepEqual(calls, ["hi"]);

  first.reject(new Error("test failure"));
  await oldWrite;
  await newWrite;
  assert.deepEqual(calls, ["hi", "gu"]);
  assert.deepEqual(unavailable, [false, false, true]);
  assert.deepEqual(warnings, ["save", "save"]);

  await controller.select(storage, "gu");
  assert.deepEqual(calls, ["hi", "gu", "gu"]);
  assert.deepEqual(unavailable, [false, false, true, false]);
});

test("a fresh controller can restore the saved locale or tolerate unavailable storage", async () => {
  const { controller, restored, warnings } = harness();
  await controller.restore({
    async getItem() {
      return "gu-Latn";
    },
  }).done;
  await controller.restore({
    async getItem() {
      throw new Error("test failure");
    },
  }).done;

  assert.deepEqual(restored, ["gu-Latn"]);
  assert.deepEqual(warnings, ["restore"]);
});
