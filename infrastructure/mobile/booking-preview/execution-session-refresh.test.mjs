import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  unlink,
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

test("a visible credential acknowledges the phase even if its temporary cleanup is delayed", async () => {
  const root = await mkdtemp(join(tmpdir(), "ordelan-session-"));
  let releaseCleanup;
  let sawCleanup;
  const cleanupGate = new Promise((resolve) => {
    releaseCleanup = resolve;
  });
  const cleanupStarted = new Promise((resolve) => {
    sawCleanup = resolve;
  });
  const roles = [];
  let removals = 0;
  const finalRemovals = [];
  const refresh = createExecutionSessionRefresher(
    root,
    async (role) => {
      roles.push(role);
      return { role, bearer: `synthetic-${roles.length}` };
    },
    {
      async removeTemporary(path) {
        if (++removals === 1) {
          sawCleanup();
          await cleanupGate;
        }
        await unlink(path);
      },
      async removeFinal(path) {
        // Record entry synchronously, before performing any asynchronous IO.
        finalRemovals.push(path);
        await unlink(path);
      },
    },
  );
  try {
    const first = refresh.issueNext();
    await cleanupStarted;
    const firstFile = join(root, "partner-execution-session.json");
    assert.equal(
      JSON.parse(await readFile(firstFile, "utf8")).bearer,
      "synthetic-1",
    );
    // The private runner can already see the first acknowledgment and finish
    // its native phase while that file's temporary cleanup is still pending.
    await refresh.issueNext();
    await refresh.issueNext();
    assert.deepEqual(roles, ["partner", "customer", "customer"]);
    assert.throws(() => refresh.issueNext(), /Unexpected/);
    const disposal = Promise.all([refresh.dispose(), refresh.dispose()]);
    // Without the pending-operation wait, removeFinal is invoked before
    // dispose returns its promise. Asserting entry, not completion, is decisive.
    assert.deepEqual(finalRemovals, []);
    releaseCleanup();
    await first;
    await disposal;
    await refresh.dispose();
    assert.equal(finalRemovals.length, 3);
    assert.deepEqual(await readdir(root), []);
  } finally {
    releaseCleanup();
    await rm(root, { recursive: true, force: true });
  }
});

test("shutdown retries a temporary removal without delaying the next phase", async () => {
  const root = await mkdtemp(join(tmpdir(), "ordelan-session-"));
  let failedPath;
  let attempts = 0;
  const refresh = createExecutionSessionRefresher(
    root,
    async (role) => ({ role, bearer: `synthetic-${role}` }),
    {
      async removeTemporary(path) {
        if (++attempts === 1) {
          failedPath = path;
          throw new Error("Synthetic temporary removal failure");
        }
        await unlink(path);
      },
    },
  );
  try {
    await refresh.issueNext();
    await refresh.issueNext();
    assert.equal(
      JSON.parse(await readFile(failedPath, "utf8")).bearer,
      "synthetic-partner",
    );
    await refresh.dispose();
    assert.equal(attempts, 3);
    assert.deepEqual(await readdir(root), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a persistent temporary removal failure lets host cleanup continue", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ordelan-session-"));
  const failure = new Error("Synthetic persistent removal failure");
  const warnings = t.mock.method(globalThis.console, "warn", () => {});
  const refresh = createExecutionSessionRefresher(
    root,
    async () => ({ bearer: "synthetic-partner" }),
    {
      async removeTemporary() {
        throw failure;
      },
    },
  );
  try {
    await refresh.issueNext();
    await refresh.dispose();
    await assert.rejects(stat(join(root, "partner-execution-session.json")), {
      code: "ENOENT",
    });
    assert.deepEqual(
      warnings.mock.calls.map((call) => call.arguments),
      [
        ["Could not remove a disposable execution session temporary file."],
        [
          "Could not remove a disposable execution session temporary file at shutdown.",
        ],
      ],
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("shutdown callers all receive a published file removal failure", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ordelan-session-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const failure = new Error("Synthetic published removal failure");
  let attempts = 0;
  const refresh = createExecutionSessionRefresher(
    root,
    async () => ({ bearer: "synthetic-partner" }),
    {
      async removeFinal() {
        attempts++;
        throw failure;
      },
    },
  );
  await refresh.issueNext();
  const requireFailure = (error) => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors, [failure]);
    return true;
  };
  await Promise.all([
    assert.rejects(refresh.dispose(), requireFailure),
    assert.rejects(refresh.dispose(), requireFailure),
  ]);
  await assert.rejects(refresh.dispose(), requireFailure);
  assert.equal(attempts, 1);
  assert.throws(() => refresh.issueNext(), /Unexpected/);
});

test("synchronous cleanup failures cannot skip other owned removals", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ordelan-session-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const failure = new Error("Synthetic synchronous published removal failure");
  const temporaryFailure = new Error(
    "Synthetic synchronous temporary removal failure",
  );
  const warnings = t.mock.method(globalThis.console, "warn", () => {});
  const finalAttempts = [];
  let temporaryAttempts = 0;
  const refresh = createExecutionSessionRefresher(
    root,
    async () => ({ bearer: "synthetic-session" }),
    {
      removeFinal(path) {
        finalAttempts.push(path);
        if (path.endsWith("partner-execution-session.json")) throw failure;
        return unlink(path);
      },
      removeTemporary(path) {
        if (++temporaryAttempts === 1 || temporaryAttempts === 4)
          throw temporaryFailure;
        return unlink(path);
      },
    },
  );
  await refresh.issueNext();
  await refresh.issueNext();
  await refresh.issueNext();
  const disposal = refresh.dispose();
  await assert.rejects(disposal, (error) => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors, [failure]);
    return true;
  });
  assert.equal(refresh.dispose(), disposal);
  assert.equal(finalAttempts.length, 3);
  assert.equal(temporaryAttempts, 4);
  await assert.rejects(stat(join(root, "customer-confirmation-session.json")), {
    code: "ENOENT",
  });
  await assert.rejects(stat(join(root, "customer-final-read-session.json")), {
    code: "ENOENT",
  });
  assert.equal(warnings.mock.calls.length, 2);
});

test("shutdown succeeds when a published session was already removed", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ordelan-session-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const refresh = createExecutionSessionRefresher(root, async (role) => ({
    bearer: `synthetic-${role}`,
  }));
  await refresh.issueNext();
  await refresh.issueNext();
  await unlink(join(root, "partner-execution-session.json"));
  await refresh.dispose();
  assert.deepEqual(await readdir(root), []);
});

test("an already removed temporary session needs no cleanup retry", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ordelan-session-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const warnings = t.mock.method(globalThis.console, "warn", () => {});
  let removals = 0;
  const refresh = createExecutionSessionRefresher(
    root,
    async () => ({ bearer: "synthetic-partner" }),
    {
      async removeTemporary(path) {
        removals++;
        await unlink(path);
        await unlink(path);
      },
    },
  );
  await refresh.issueNext();
  await refresh.dispose();
  assert.equal(removals, 1);
  assert.equal(warnings.mock.calls.length, 0);
  assert.deepEqual(await readdir(root), []);
});
