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

test("a late restore cannot replace the selected language", async () => {
  const { controller, restored, selected } = harness();
  const lateRead = Promise.withResolvers();
  const pending = controller.restore({ getItem: () => lateRead.promise });
  await controller.select({ async setItem() {} }, "gu");
  lateRead.resolve("en");
  await pending.done;

  assert.deepEqual(selected, ["gu"]);
  assert.deepEqual(restored, []);
});

test("cancelling a pending restore ignores its result without a selection", async () => {
  const { controller, restored } = harness();
  const read = Promise.withResolvers();
  const pending = controller.restore({ getItem: () => read.promise });
  await Promise.resolve();
  pending.cancel();
  read.resolve("hi");
  await pending.done;
  assert.deepEqual(restored, []);

  await controller.restore({ getItem: async () => "hi" }).done;
  assert.deepEqual(restored, ["hi"]);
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
  await Promise.resolve();
  assert.deepEqual(calls, ["hi"]);
  const newWrite = controller.select(storage, "gu");
  assert.deepEqual(selected, ["hi", "gu"]);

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

test("only the latest queued choice is written after an active save", async () => {
  const { controller, selected, unavailable } = harness();
  const activeWrite = Promise.withResolvers();
  const calls = [];
  let saved = null;
  const storage = {
    async setItem(_key, value) {
      calls.push(value);
      if (calls.length === 1) await activeWrite.promise;
      saved = value;
    },
    async getItem() {
      return saved;
    },
  };

  const first = controller.select(storage, "hi");
  await Promise.resolve();
  assert.deepEqual(calls, ["hi"]);

  const second = controller.select(storage, "gu");
  const third = controller.select(storage, "hi-Latn");
  const latest = controller.select(storage, "gu-Latn");
  assert.deepEqual(selected, ["hi", "gu", "hi-Latn", "gu-Latn"]);
  assert.deepEqual(calls, ["hi"]);

  activeWrite.resolve();
  await Promise.all([first, second, third, latest]);
  assert.deepEqual(calls, ["hi", "gu-Latn"]);
  assert.deepEqual(unavailable, [false, false, false, false]);

  const restarted = harness();
  await restarted.controller.restore(storage).done;
  assert.deepEqual(restarted.restored, ["gu-Latn"]);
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
