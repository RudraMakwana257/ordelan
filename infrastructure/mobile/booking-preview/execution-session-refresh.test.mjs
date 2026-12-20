import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createExecutionSessionRefresher } from "./execution-session-refresh.mjs";

test("private phase renewal is bounded, ordered, non-overwriting and cleans up", async () => {
  const root = await mkdtemp(join(tmpdir(), "ordelan-session-"));
  let sequence = 0;
  let release;
  const blocker = new Promise((resolve) => {
    release = resolve;
  });
  const refresh = createExecutionSessionRefresher(root, async (role) => {
    if (!sequence) await blocker;
    return { role, bearer: `synthetic-${++sequence}` };
  });
  try {
    const first = refresh.issueNext();
    assert.throws(() => refresh.issueNext(), /Unexpected/);
    assert.deepEqual(await readdir(root), []);
    release();
    await first;
    for (let i = 0; i < 2; i++) await refresh.issueNext();
    const files = [
      ["partner-execution", "partner", 1],
      ["customer-confirmation", "customer", 2],
      ["customer-final-read", "customer", 3],
    ];
    for (const [phase, role, n] of files) {
      const path = join(root, phase + "-session.json");
      assert.equal((await stat(path)).mode & 0o777, 0o600);
      assert.deepEqual(JSON.parse(await readFile(path, "utf8")), {
        role,
        bearer: `synthetic-${n}`,
      });
    }
    assert.throws(() => refresh.issueNext(), /Unexpected/);
    await refresh.dispose();
    assert.deepEqual(await readdir(root), []);
    assert.throws(() => refresh.issueNext(), /Unexpected/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a pre-existing phase file is never replaced", async () => {
  const root = await mkdtemp(join(tmpdir(), "ordelan-session-"));
  const path = join(root, "partner-execution-session.json");
  await writeFile(path, "previous", { mode: 0o600 });
  const refresh = createExecutionSessionRefresher(root, async () => ({
    bearer: "never published",
  }));
  try {
    await assert.rejects(refresh.issueNext(), { code: "EEXIST" });
    assert.equal(await readFile(path, "utf8"), "previous");
    await refresh.dispose();
    assert.equal(await readFile(path, "utf8"), "previous");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
