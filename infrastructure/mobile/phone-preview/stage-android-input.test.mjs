import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import process from "node:process";
import test from "node:test";
import { fileURLToPath, URL } from "node:url";

const script = fileURLToPath(
  new URL("./stage-android-input.mjs", import.meta.url),
);

test(
  "Android staging only forwards a regular owner-private session within the byte limit",
  { skip: process.platform === "win32" },
  (t) => {
    const directory = mkdtempSync(join(tmpdir(), "ordelan-android-handoff-"));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    // Mark an attempted handoff without using ADB or exposing staged data.
    writeFileSync(join(directory, "adb"), "#!/bin/sh\nprintf device\n", {
      mode: 0o700,
    });
    const source = join(directory, "session.json");
    const claims = Buffer.from(
      JSON.stringify({
        iss: "https://ordelan-simulator-fixture.invalid/auth/v1",
        aud: "authenticated",
        aal: "aal1",
        exp: Math.floor(Date.now() / 1000) + 300,
      }),
    ).toString("base64url");
    const session = JSON.stringify({
      origin: "https://127.0.0.1:18443",
      bearer: `synthetic.${claims}.placeholder`,
      key: "synthetic-test-key",
      serviceId: "10000000-0000-4000-8000-000000000001",
    });
    function stage(path) {
      return spawnSync(
        process.execPath,
        [script, "partner", "synthetic-serial", "session", path],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            PATH: `${directory}${delimiter}${process.env.PATH ?? ""}`,
          },
          timeout: 5000,
        },
      );
    }

    writeFileSync(source, session.padEnd(60000, " "), { mode: 0o600 });
    const accepted = stage(source);
    assert.equal(accepted.status, 0, accepted.stderr);
    assert.match(accepted.stdout, /Staged private partner session input/);

    writeFileSync(source, session.padEnd(60001, " "));
    chmodSync(source, 0o600);
    const oversized = stage(source);
    assert.equal(oversized.status, 1);
    assert.match(
      oversized.stderr,
      /Expected a small owner-private fixture file/,
    );

    writeFileSync(source, session);
    chmodSync(source, 0o640);
    const shared = stage(source);
    assert.equal(shared.status, 1);
    assert.match(shared.stderr, /Expected a small owner-private fixture file/);

    const nonFile = stage(directory);
    assert.equal(nonFile.status, 1);
    assert.match(nonFile.stderr, /Expected a small owner-private fixture file/);
  },
);
