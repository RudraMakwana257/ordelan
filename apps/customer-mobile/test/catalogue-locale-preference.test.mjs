import assert from "node:assert/strict";
import test from "node:test";
import { createCatalogueLocalePreference } from "../app/catalogue-locale-preference.ts";

// Assert outside the callback, which deliberately cannot poison storage work.
function expectNoWarnings(t) {
  const warnings = [];
  t.after(() => assert.deepEqual(warnings, []));
  return (operation) => warnings.push(operation);
}

test("each preview language can be restored by a new instance without changing Safety Help", async (t) => {
  const items = new Map([["ordelan.safety.locale", "hi"]]);
  const storage = {
    getItem: async (key) => items.get(key) ?? null,
    setItem: async (key, value) => {
      items.set(key, value);
    },
  };
  const warn = expectNoWarnings(t);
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

test("a late storage read cannot replace a newly selected language", async (t) => {
  const read = Promise.withResolvers();
  let reads = 0;
  const pref = createCatalogueLocalePreference(
    {
      getItem: () => {
        reads += 1;
        return read.promise;
      },
      setItem: async () => {},
    },
    expectNoWarnings(t),
  );
  const pending = pref.restore(() => assert.fail("stale selection applied"));
  await Promise.resolve();
  assert.equal(reads, 1);
  await pref.save("hi-Latn");
  read.resolve("gu");
  await pending.done;
});

test("a read superseded by a local selection can restore the verified locale after a failed save", async () => {
  const read = Promise.withResolvers();
  const readStarted = Promise.withResolvers();
  const write = Promise.withResolvers();
  const warnings = [];
  const restored = [];
  let reads = 0;
  const storage = {
    getItem() {
      if (reads++ > 0) return Promise.reject(new Error("read unavailable"));
      readStarted.resolve();
      return read.promise;
    },
    setItem: () => write.promise,
  };
  const warn = (operation) => warnings.push(operation);
  const first = createCatalogueLocalePreference(storage, warn);
  const restoring = first.restore(() =>
    assert.fail("local selection overridden"),
  );
  await readStarted.promise;
  const saving = first.save("hi-Latn");
  read.resolve("gu");
  await restoring.done;
  write.reject(new Error("write rejected"));
  await saving;
  await createCatalogueLocalePreference(storage, warn).restore((value) =>
    restored.push(value),
  ).done;
  assert.deepEqual(restored, ["gu"]);
  assert.deepEqual(warnings, ["write", "read"]);
});

test("unmount cancels a pending restore", async (t) => {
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
    expectNoWarnings(t),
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

test("a remounted catalogue saves after every older queued selection", async (t) => {
  const firstWrite = Promise.withResolvers();
  const writes = [];
  let saved = "en";
  const storage = {
    getItem: async () => saved,
    async setItem(_key, language) {
      writes.push(language);
      if (language === "hi") await firstWrite.promise;
      saved = language;
    },
  };
  const warn = expectNoWarnings(t);
  const previous = createCatalogueLocalePreference(storage, warn);
  const first = previous.save("hi");
  const second = previous.save("gu");
  await Promise.resolve();

  const remounted = createCatalogueLocalePreference(storage, warn);
  const latest = remounted.save("gu-Latn");
  await Promise.resolve();
  firstWrite.resolve();
  await Promise.all([first, second, latest]);
  assert.deepEqual(writes, ["hi", "gu", "gu-Latn"]);
  assert.equal(saved, "gu-Latn");
});

test("a remounted catalogue restores the live language during a stalled save", async (t) => {
  const delayedWrite = Promise.withResolvers();
  const writes = [];
  let reads = 0;
  let saved = "en";
  const storage = {
    async getItem() {
      reads++;
      return saved;
    },
    async setItem(_key, language) {
      writes.push(language);
      if (language === "hi-Latn") await delayedWrite.promise;
      saved = language;
    },
  };
  const warn = expectNoWarnings(t);
  const previous = createCatalogueLocalePreference(storage, warn);
  const first = previous.save("hi-Latn");
  const latest = previous.save("gu-Latn");
  const remounted = createCatalogueLocalePreference(storage, warn);
  const restored = [];
  const restoring = remounted.restore((value) => restored.push(value));

  try {
    await Promise.resolve();
    assert.deepEqual(restored, ["gu-Latn"]);
    assert.deepEqual(writes, ["hi-Latn"]);
    assert.equal(reads, 0);
    assert.equal(saved, "en");
  } finally {
    delayedWrite.resolve();
    await Promise.all([first, latest, restoring.done]);
  }

  assert.deepEqual(writes, ["hi-Latn", "gu-Latn"]);
  assert.equal(saved, "gu-Latn");
  const persisted = [];
  await createCatalogueLocalePreference(storage, warn).restore((value) =>
    persisted.push(value),
  ).done;
  assert.deepEqual(persisted, ["gu-Latn"]);
  assert.equal(reads, 1);
});

test("a restore refreshes a successful read if another catalogue saves meanwhile", async (t) => {
  const started = Promise.withResolvers();
  const oldRead = Promise.withResolvers();
  let saved = "en";
  let reads = 0;
  const storage = {
    async getItem() {
      if (reads++ === 0) {
        started.resolve();
        return oldRead.promise;
      }
      return saved;
    },
    async setItem(_key, language) {
      saved = language;
    },
  };
  const warn = expectNoWarnings(t);
  const restored = [];
  const restoring = createCatalogueLocalePreference(storage, warn).restore(
    (value) => restored.push(value),
  );
  await started.promise;
  await createCatalogueLocalePreference(storage, warn).save("gu-Latn");
  oldRead.resolve("en");
  await restoring.done;
  assert.equal(reads, 2);
  assert.deepEqual(restored, ["gu-Latn"]);
});

test("a remounted catalogue reconciles a provisional language after a failed save", async () => {
  for (const stored of [
    "gu",
    null,
    new Error("Synthetic storage read failure"),
  ]) {
    const write = Promise.withResolvers();
    const restored = [];
    const warnings = [];
    const storage = {
      async getItem() {
        if (stored instanceof Error) throw stored;
        return stored;
      },
      setItem: () => write.promise,
    };
    const warn = (operation) => warnings.push(operation);
    const saving = createCatalogueLocalePreference(storage, warn).save(
      "hi-Latn",
    );
    const remounted = createCatalogueLocalePreference(storage, warn);
    const restoring = remounted.restore((value) => restored.push(value));
    await Promise.resolve();
    assert.deepEqual(restored, ["hi-Latn"]);

    write.reject(new Error("Synthetic storage write failure"));
    await Promise.all([saving, restoring.done]);
    const readFailed = stored instanceof Error;
    assert.deepEqual(
      restored,
      readFailed || stored === null
        ? ["hi-Latn", null]
        : ["hi-Latn", null, stored],
    );
    assert.deepEqual(warnings, readFailed ? ["write", "read"] : ["write"]);
  }
});

test("a restore retries a failed read superseded by another catalogue save", async () => {
  const started = Promise.withResolvers();
  const oldRead = Promise.withResolvers();
  let saved = "en";
  let reads = 0;
  const storage = {
    async getItem() {
      if (reads++ === 0) {
        started.resolve();
        return oldRead.promise;
      }
      return saved;
    },
    async setItem(_key, language) {
      saved = language;
    },
  };
  const warnings = [];
  const restored = [];
  const warn = (operation) => warnings.push(operation);
  const restoring = createCatalogueLocalePreference(storage, warn).restore(
    (value) => restored.push(value),
  );
  await started.promise;
  await createCatalogueLocalePreference(storage, warn).save("hi-Latn");
  oldRead.reject(new Error("Earlier fixture read failed"));
  await restoring.done;
  assert.equal(reads, 2);
  assert.deepEqual(restored, ["hi-Latn"]);
  assert.deepEqual(warnings, []);
});

test("a rejected provisional language is cleared before reconciliation settles", async () => {
  const write = Promise.withResolvers();
  const read = Promise.withResolvers();
  const readStarted = Promise.withResolvers();
  const restored = [];
  const warnings = [];
  const storage = {
    getItem() {
      readStarted.resolve();
      return read.promise;
    },
    setItem: () => write.promise,
  };
  const warn = (operation) => warnings.push(operation);
  const saving = createCatalogueLocalePreference(storage, warn).save("hi-Latn");
  const restoring = createCatalogueLocalePreference(storage, warn).restore(
    (value) => restored.push(value),
  );
  await Promise.resolve();
  assert.deepEqual(restored, ["hi-Latn"]);

  write.reject(new Error("Synthetic storage write failure"));
  try {
    await readStarted.promise;
    assert.deepEqual(restored, ["hi-Latn", null]);
    assert.deepEqual(warnings, ["write"]);
  } finally {
    read.resolve("gu");
    await Promise.all([saving, restoring.done]);
  }
  assert.deepEqual(restored, ["hi-Latn", null, "gu"]);
});

test("a rejected provisional write cannot override a local selection or cancelled restore", async () => {
  for (const cancel of [true, false]) {
    const write = Promise.withResolvers();
    const restored = [];
    const warnings = [];
    const storage = {
      getItem: async () => assert.fail("obsolete reconciliation read"),
      setItem: async (_key, locale) => {
        if (locale === "hi-Latn") await write.promise;
      },
    };
    const warn = (operation) => warnings.push(operation);
    const saving = createCatalogueLocalePreference(storage, warn).save(
      "hi-Latn",
    );
    const remounted = createCatalogueLocalePreference(storage, warn);
    const restoring = remounted.restore((value) => restored.push(value));
    await Promise.resolve();
    assert.deepEqual(restored, ["hi-Latn"]);

    let localSave;
    if (cancel) restoring.cancel();
    else localSave = remounted.save("gu-Latn");
    write.reject(new Error("Synthetic storage write failure"));
    await Promise.all([saving, restoring.done, localSave]);
    assert.deepEqual(restored, ["hi-Latn"]);
    assert.deepEqual(warnings, ["write"]);
  }
});

test("a failed refresh retains the last verified storage read, not a rejected choice", async () => {
  const started = Promise.withResolvers();
  const firstRead = Promise.withResolvers();
  const restored = [];
  const warnings = [];
  let reads = 0;
  const storage = {
    getItem() {
      if (reads++ === 0) {
        started.resolve();
        return firstRead.promise;
      }
      return Promise.reject(new Error("refresh unavailable"));
    },
    setItem: async () => {
      throw new Error("write rejected");
    },
  };
  const warn = (operation) => warnings.push(operation);
  const restoring = createCatalogueLocalePreference(storage, warn).restore(
    (value) => restored.push(value),
  );
  await started.promise;
  await createCatalogueLocalePreference(storage, warn).save("hi-Latn");
  firstRead.resolve("gu");
  await restoring.done;
  assert.equal(reads, 2);
  assert.deepEqual(restored, ["gu"]);
  assert.deepEqual(warnings, ["write", "read"]);
});

test("a throwing write warning cannot poison the next catalogue save", async () => {
  const writes = [];
  const storage = {
    getItem: async () => writes.at(-1),
    async setItem(_key, value) {
      if (value === "hi") throw new Error("write rejected");
      writes.push(value);
    },
  };
  const pref = createCatalogueLocalePreference(storage, () => {
    throw new Error("warning callback unavailable");
  });
  const first = pref.save("hi");
  const second = pref.save("gu");
  await Promise.all([first, second]);
  assert.deepEqual(writes, ["gu"]);
});

test("a failed refresh prefers a newer confirmed write over an older read", async () => {
  const started = Promise.withResolvers();
  const firstRead = Promise.withResolvers();
  const restored = [];
  const warnings = [];
  let reads = 0;
  const storage = {
    getItem() {
      if (reads++ === 0) {
        started.resolve();
        return firstRead.promise;
      }
      return Promise.reject(new Error("refresh unavailable"));
    },
    async setItem(_key, value) {
      if (value === "hi-Latn") throw new Error("write rejected");
    },
  };
  const warn = (operation) => warnings.push(operation);
  const restoring = createCatalogueLocalePreference(storage, warn).restore(
    (value) => restored.push(value),
  );
  await started.promise;
  const writer = createCatalogueLocalePreference(storage, warn);
  await writer.save("gu-Latn");
  await writer.save("hi-Latn");
  firstRead.resolve("gu");
  await restoring.done;
  assert.equal(reads, 2);
  assert.deepEqual(restored, ["gu-Latn"]);
  assert.deepEqual(warnings, ["write", "read"]);
});

test("a rejected provisional choice restores the earlier confirmed locale before a failed read", async () => {
  const write = Promise.withResolvers();
  const read = Promise.withResolvers();
  const readStarted = Promise.withResolvers();
  const restored = [];
  const warnings = [];
  const storage = {
    getItem() {
      readStarted.resolve();
      return read.promise;
    },
    async setItem(_key, locale) {
      if (locale === "hi-Latn") await write.promise;
    },
  };
  const warn = (operation) => warnings.push(operation);
  const writer = createCatalogueLocalePreference(storage, warn);
  await writer.save("gu");
  const saving = writer.save("hi-Latn");
  const restoring = createCatalogueLocalePreference(storage, warn).restore(
    (value) => restored.push(value),
  );
  await Promise.resolve();
  assert.deepEqual(restored, ["hi-Latn"]);
  write.reject(new Error("write rejected"));
  try {
    await readStarted.promise;
    assert.deepEqual(restored, ["hi-Latn", "gu"]);
  } finally {
    read.reject(new Error("read unavailable"));
    await Promise.all([saving, restoring.done]);
  }
  assert.deepEqual(restored, ["hi-Latn", "gu"]);
  assert.deepEqual(warnings, ["write", "read"]);
});

test("a first unavailable read can recover a known confirmed locale", async () => {
  const restored = [];
  const warnings = [];
  const storage = {
    getItem: async () => {
      throw new Error("read unavailable");
    },
    async setItem(_key, locale) {
      if (locale === "hi-Latn") throw new Error("write rejected");
    },
  };
  const warn = (operation) => warnings.push(operation);
  const writer = createCatalogueLocalePreference(storage, warn);
  await writer.save("gu");
  await writer.save("hi-Latn");
  await createCatalogueLocalePreference(storage, warn).restore((value) =>
    restored.push(value),
  ).done;
  assert.deepEqual(restored, ["gu"]);
  assert.deepEqual(warnings, ["write", "read"]);
});

test("a display callback error is not a storage read warning", async () => {
  const warnings = [];
  const error = new Error("display failed");
  const storage = { getItem: async () => "gu", setItem: async () => {} };
  const restoring = createCatalogueLocalePreference(storage, (operation) =>
    warnings.push(operation),
  ).restore(() => {
    throw error;
  });
  await assert.rejects(restoring.done, error);
  assert.deepEqual(warnings, []);
});

test("a rejected first provisional save keeps a locale previously confirmed by a disk read", async () => {
  const write = Promise.withResolvers();
  const read = Promise.withResolvers();
  const readStarted = Promise.withResolvers();
  const restored = [];
  const warnings = [];
  let reads = 0;
  const storage = {
    getItem() {
      if (reads++ === 0) return Promise.resolve("gu");
      readStarted.resolve();
      return read.promise;
    },
    setItem: () => write.promise,
  };
  const warn = (operation) => warnings.push(operation);
  const previous = createCatalogueLocalePreference(storage, warn);
  const previouslyRestored = [];
  await previous.restore((value) => previouslyRestored.push(value)).done;
  assert.deepEqual(previouslyRestored, ["gu"]);
  const saving = previous.save("hi-Latn");
  const restoring = createCatalogueLocalePreference(storage, warn).restore(
    (value) => restored.push(value),
  );
  await Promise.resolve();
  assert.deepEqual(restored, ["hi-Latn"]);
  write.reject(new Error("write rejected"));
  try {
    await readStarted.promise;
    assert.deepEqual(restored, ["hi-Latn", "gu"]);
  } finally {
    read.reject(new Error("read unavailable"));
    await Promise.all([saving, restoring.done]);
  }
  assert.deepEqual(restored, ["hi-Latn", "gu"]);
  assert.deepEqual(warnings, ["write", "read"]);
});

test("an older disk read uses the newer confirmed value for display and fallback", async (t) => {
  for (const confirmed of ["gu-Latn", null]) {
    await t.test(String(confirmed), () => verifyReadOrder(confirmed));
  }
});

async function verifyReadOrder(confirmed) {
  const older = Promise.withResolvers();
  const warnings = [];
  let reads = 0;
  const storage = {
    getItem() {
      if (reads++ === 0) return older.promise;
      if (reads === 2) return Promise.resolve(confirmed);
      return Promise.reject(new Error("read unavailable"));
    },
    setItem: async () => {},
  };
  const warn = (operation) => warnings.push(operation);
  const earlier = [];
  const firstRestore = createCatalogueLocalePreference(storage, warn).restore(
    (value) => earlier.push(value),
  );
  await Promise.resolve();
  assert.equal(reads, 1);
  const newer = [];
  await createCatalogueLocalePreference(storage, warn).restore((value) =>
    newer.push(value),
  ).done;
  assert.deepEqual(newer, [confirmed]);
  older.resolve("gu");
  await firstRestore.done;
  assert.deepEqual(earlier, [confirmed]);
  const fallback = [];
  await createCatalogueLocalePreference(storage, warn).restore((value) =>
    fallback.push(value),
  ).done;
  assert.deepEqual(fallback, [confirmed]);
  assert.deepEqual(warnings, ["read"]);
}

test("an older failed save does not roll back a newer pending language", async () => {
  const olderWrite = Promise.withResolvers();
  const newerWrite = Promise.withResolvers();
  const newerDisplayed = Promise.withResolvers();
  const restored = [];
  const warnings = [];
  let saved = "en";
  const storage = {
    getItem: async () => saved,
    async setItem(_key, locale) {
      await (locale === "hi" ? olderWrite.promise : newerWrite.promise);
      saved = locale;
    },
  };
  const warn = (operation) => warnings.push(operation);
  const first = createCatalogueLocalePreference(storage, warn);
  await first.restore(() => {}).done;

  const savingOlder = first.save("hi");
  const restoring = createCatalogueLocalePreference(storage, warn).restore(
    (locale) => {
      restored.push(locale);
      if (locale === "gu") newerDisplayed.resolve();
    },
  );
  await Promise.resolve();
  const savingNewer = first.save("gu");

  olderWrite.reject(new Error("synthetic older save failure"));
  await newerDisplayed.promise;
  const whilePending = [...restored];
  newerWrite.resolve();
  await Promise.all([savingOlder, savingNewer, restoring.done]);

  assert.deepEqual(whilePending, ["hi", "gu"]);
  assert.deepEqual(restored, ["hi", "gu"]);
  assert.deepEqual(warnings, ["write"]);
  assert.equal(saved, "gu");
});
