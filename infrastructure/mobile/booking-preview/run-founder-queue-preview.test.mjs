import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import { promisify } from "node:util";
import test from "node:test";

const run = promisify(execFile);
const launcher = fileURLToPath(
  new URL("./run-founder-queue-preview.mjs", import.meta.url),
);

test("the founder launcher rejects a session pipe with no writer", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ordelan-founder-session-"));
  try {
    const session = join(directory, "dispatch-operator-session.json");
    await run("mkfifo", ["-m", "600", session]);
    // Exercise the launcher with captured output while satisfying its TTY gate.
    const terminal = `data:text/javascript,${encodeURIComponent(
      'import process from "node:process"; Object.defineProperty(process.stdout, "isTTY", { value: true });',
    )}`;
    await assert.rejects(
      run(process.execPath, ["--import", terminal, launcher, session], {
        timeout: 2_000,
      }),
      {
        code: 1,
        killed: false,
        stdout: "",
        stderr: "Could not open the disposable founder preview.\n",
      },
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
