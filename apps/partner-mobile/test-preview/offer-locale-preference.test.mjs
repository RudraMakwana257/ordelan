import assert from "node:assert/strict";
import test from "node:test";
import { createOfferLocalePreference } from "./offer-locale-preference.ts";

test("all five offer languages restore in a fresh runtime without changing Safety Help", async () => {
  const safetyKey = "ordelan.safety.locale";
  const values = new Map([[safetyKey, "hi"]]);
  const storage = {
    getItem: async (key) => values.get(key) ?? null,
    setItem: async (key, value) => values.set(key, value),
  };
  const warnings = [];
  const report = (operation) => warnings.push(operation);
  for (const locale of ["en", "hi", "gu", "hi-Latn", "gu-Latn"]) {
    await createOfferLocalePreference(storage, report).save(locale);
    const restored = [];
    await createOfferLocalePreference(storage, report).restore((value) =>
      restored.push(value),
    ).done;
    assert.deepEqual(restored, [locale]);
    assert.equal(values.get(safetyKey), "hi");
  }
  assert.deepEqual(warnings, []);
});

test("a late restore cannot override a tap and a remount gets the latest choice", async () => {
  const read = Promise.withResolvers();
  const writeStarted = Promise.withResolvers();
  const firstWrite = Promise.withResolvers();
  const writes = [];
  const warnings = [];
  const preference = createOfferLocalePreference(
    {
      getItem: () => read.promise,
      async setItem(_key, locale) {
        writes.push(locale);
        if (writes.length === 1) {
          writeStarted.resolve();
          await firstWrite.promise;
        }
      },
    },
    (operation) => warnings.push(operation),
  );
  const restored = [];
  const pending = preference.restore((value) => restored.push(value));
  const first = preference.save("hi-Latn");
  await writeStarted.promise;
  const second = preference.save("gu-Latn");
  read.resolve("hi");
  await pending.done;
  assert.deepEqual(restored, []);
  assert.deepEqual(writes, ["hi-Latn"]);
  await preference.restore((value) => restored.push(value)).done;
  assert.deepEqual(restored, ["gu-Latn"]);
  firstWrite.resolve();
  await Promise.all([first, second]);
  assert.deepEqual(writes, ["hi-Latn", "gu-Latn"]);
  assert.deepEqual(warnings, []);
});

test("selecting another language skips choices still waiting to be saved", async () => {
  const writeStarted = Promise.withResolvers();
  const firstWrite = Promise.withResolvers();
  const writes = [];
  const warnings = [];
  const preference = createOfferLocalePreference(
    {
      getItem: async () => null,
      async setItem(_key, locale) {
        writes.push(locale);
        if (writes.length === 1) {
          writeStarted.resolve();
          await firstWrite.promise;
        }
      },
    },
    (operation) => warnings.push(operation),
  );
  const first = preference.save("hi");
  await writeStarted.promise;
  const superseded = preference.save("hi-Latn");
  const latest = preference.save("gu-Latn");
  firstWrite.resolve();
  await Promise.all([first, superseded, latest]);
  assert.deepEqual(writes, ["hi", "gu-Latn"]);
  assert.deepEqual(warnings, []);
});

test("unsupported or unfetched values leave the default and a failed write allows another save", async () => {
  const read = Promise.withResolvers();
  const warnings = [];
  const applied = [];
  const writes = [];
  const newPreference = (getItem) =>
    createOfferLocalePreference(
      {
        getItem,
        async setItem(_key, locale) {
          writes.push(locale);
          if (writes.length === 1) throw new Error("storage unavailable");
        },
      },
      (operation) => warnings.push(operation),
    );
  const apply = (value) => applied.push(value);
  const pending = newPreference(() => read.promise).restore(apply);
  pending.cancel();
  read.resolve("hi");
  await pending.done;
  await newPreference(async () => "unsupported").restore(apply).done;
  const preference = newPreference(async () => {
    throw new Error("storage unavailable");
  });
  await preference.restore(apply).done;
  assert.deepEqual(applied, []);
  await preference.save("hi");
  await preference.save("gu");
  assert.deepEqual(warnings, ["read", "write"]);
  assert.deepEqual(writes, ["hi", "gu"]);
});

test("a throwing storage warning does not block the next language save", async () => {
  let saved = null;
  const warnings = [];
  const preference = createOfferLocalePreference(
    {
      getItem: async () => saved,
      async setItem(_key, locale) {
        if (locale === "hi") throw new Error("storage unavailable");
        saved = locale;
      },
    },
    (operation) => {
      warnings.push(operation);
      throw new Error("warning reporter unavailable");
    },
  );

  const first = await Promise.allSettled([preference.save("hi")]);
  const second = await Promise.allSettled([preference.save("gu")]);
  assert.equal(saved, "gu");
  assert.equal(first[0].status, "fulfilled");
  assert.equal(second[0].status, "fulfilled");
  assert.deepEqual(warnings, ["write"]);
});

test("a throwing read warning leaves the default language available", async () => {
  const applied = [];
  const warnings = [];
  const preference = createOfferLocalePreference(
    {
      async getItem() {
        throw new Error("storage unavailable");
      },
      setItem: async () => {},
    },
    (operation) => {
      warnings.push(operation);
      throw new Error("warning reporter unavailable");
    },
  );
  await preference.restore((locale) => applied.push(locale)).done;
  assert.deepEqual(applied, []);
  assert.deepEqual(warnings, ["read"]);
});

test("only the current language warns when two in-flight saves fail", async () => {
  const started = Promise.withResolvers();
  const firstWrite = Promise.withResolvers();
  const warnings = [];
  let warningsBeforeCurrentWrite;
  const preference = createOfferLocalePreference(
    {
      getItem: async () => null,
      async setItem(_key, locale) {
        if (locale === "hi") {
          started.resolve();
          await firstWrite.promise;
          return;
        }
        warningsBeforeCurrentWrite = warnings.length;
        throw new Error("current preference storage unavailable");
      },
    },
    (operation) => warnings.push(operation),
  );
  const first = preference.save("hi");
  await started.promise;
  const current = preference.save("gu-Latn");
  firstWrite.reject(new Error("superseded preference storage unavailable"));
  await Promise.all([first, current]);
  assert.equal(warningsBeforeCurrentWrite, 0);
  assert.deepEqual(warnings, ["write"]);
});
