import assert from "node:assert/strict";
import test from "node:test";
import { createCatalogueLocalePreference } from "../app/catalogue-locale-preference.ts";

test("each preview language can be restored by a new instance without changing Safety Help", async () => {
  const items = new Map([["ordelan.safety.locale", "hi"]]);
  const storage = {
    getItem: async (key) => items.get(key) ?? null,
    setItem: async (key, value) => {
      items.set(key, value);
    },
  };
  const warn = () => assert.fail("unexpected storage warning");
  for (const language of ["en", "hi", "gu", "hi-Latn", "gu-Latn"]) {
    await createCatalogueLocalePreference(storage, warn).save(language);
    let restored;
    const fresh = createCatalogueLocalePreference(storage, warn);
    await fresh.restore((value) => {
      restored = value;
    }).done;
    assert.equal(restored, language);
  }
  assert.equal(items.get("ordelan.safety.locale"), "hi");
});

test("a late storage read cannot replace a newly selected language", async () => {
  const read = Promise.withResolvers();
  const pref = createCatalogueLocalePreference(
    {
      getItem: () => read.promise,
      setItem: async () => {},
    },
    () => assert.fail("unexpected storage warning"),
  );
  const pending = pref.restore(() => assert.fail("stale selection applied"));
  await pref.save("hi-Latn");
  read.resolve("gu");
  await pending.done;
});

test("unmount cancels a pending restore", async () => {
  const read = Promise.withResolvers();
  let reads = 0;
  let restored = 0;
  const pref = createCatalogueLocalePreference(
    {
      getItem: () => {
        reads += 1;
        return read.promise;
      },
      setItem: async () => {},
    },
    () => assert.fail("unexpected storage warning"),
  );
  const pending = pref.restore(() => {
    restored += 1;
  });
  await Promise.resolve();
  assert.equal(reads, 1);
  pending.cancel();
  read.resolve("hi");
  await pending.done;
  assert.equal(restored, 0);
});

test("writes stay ordered and recover after a failed first save", async () => {
  const firstWrite = Promise.withResolvers();
  const writes = [];
  const pref = createCatalogueLocalePreference(
    {
      getItem: async () => {
        throw new Error("fixture read unavailable");
      },
      setItem: async (_key, value) => {
        writes.push(value);
        if (value === "hi") await firstWrite.promise;
      },
    },
    (operation) => writes.push(operation),
  );
  await pref.restore(() =>
    assert.fail("an unavailable read must not change the language"),
  ).done;
  const first = pref.save("hi");
  const last = pref.save("gu-Latn");
  await Promise.resolve();
  assert.deepEqual(writes, ["read", "hi"]);
  firstWrite.reject(new Error("fixture write unavailable"));
  await Promise.all([first, last]);
  assert.deepEqual(writes, ["read", "hi", "write", "gu-Latn"]);
});
