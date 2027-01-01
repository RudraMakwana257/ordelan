import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import process from "node:process";
import test from "node:test";
import { fileURLToPath, URL } from "node:url";

const script = fileURLToPath(
  new URL("./stage-android-input.mjs", import.meta.url),
);

test(
  "Android staging validates the private session before invoking ADB",
  { skip: process.platform === "win32" },
  async (t) => {
    const directory = mkdtempSync(join(tmpdir(), "ordelan-android-handoff-"));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    // Mark an attempted handoff without using ADB or exposing staged data.
    const calls = join(directory, "adb-calls.log");
    writeFileSync(
      join(directory, "adb"),
      '#!/bin/sh\nprintf "called\\n" >> "$ORDELAN_TEST_ADB_CALLS"\nprintf device\n',
      { mode: 0o700 },
    );
    const source = join(directory, "session.json");
    const claims = {
      iss: "https://ordelan-simulator-fixture.invalid/auth/v1",
      aud: "authenticated",
      aal: "aal1",
      exp: Math.floor(Date.now() / 1000) + 300,
    };
    function sessionWithClaims(input, origin = "https://127.0.0.1:18443") {
      const encoded = Buffer.from(JSON.stringify(input)).toString("base64url");
      return JSON.stringify({
        origin,
        bearer: `synthetic.${encoded}.placeholder`,
        key: "synthetic-test-key",
        serviceId: "10000000-0000-4000-8000-000000000001",
      });
    }
    const session = sessionWithClaims(claims);
    function stage(path, nodeArgs = [], kind = "session") {
      writeFileSync(calls, "");
      return spawnSync(
        process.execPath,
        [...nodeArgs, script, "partner", "synthetic-serial", kind, path],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            PATH: `${directory}${delimiter}${process.env.PATH ?? ""}`,
            ORDELAN_TEST_ADB_CALLS: calls,
          },
          timeout: 5000,
        },
      );
    }
    function assertRejected(
      result,
      message = /Expected a small owner-private fixture file/,
    ) {
      assert.equal(result.status, 1, result.error?.message ?? result.stderr);
      assert.match(result.stderr, message);
      assert.equal(readFileSync(calls, "utf8"), "");
    }

    writeFileSync(source, session.padEnd(60000, " "), { mode: 0o600 });
    const accepted = stage(source);
    assert.equal(accepted.status, 0, accepted.stderr);
    assert.match(accepted.stdout, /Staged private partner session input/);
    assert.equal(readFileSync(calls, "utf8"), "called\n".repeat(4));

    const sessionWithNote = Buffer.from(
      JSON.stringify({ ...JSON.parse(session), fixtureNote: "ગુજરાતી" }),
    );
    writeFileSync(source, sessionWithNote);
    const validUtf8 = stage(source);
    assert.equal(validUtf8.status, 0, validUtf8.stderr);
    assert.equal(readFileSync(calls, "utf8"), "called\n".repeat(4));

    const noteStart = sessionWithNote.indexOf(Buffer.from("ગુજરાતી"));
    assert.notEqual(noteStart, -1);
    sessionWithNote[noteStart] = 0xff;
    writeFileSync(source, sessionWithNote);
    assertRejected(stage(source), /Invalid UTF-8 in private fixture file/);

    writeFileSync(source, `\uFEFF${session}`);
    assertRejected(stage(source), /Invalid private fixture JSON/);

    const validProbe = stage("https://127.0.0.1:18443", [], "probe");
    assert.equal(validProbe.status, 0, validProbe.stderr);
    assert.equal(readFileSync(calls, "utf8"), "called\n".repeat(4));

    for (const port of [0, 8081, 8082]) {
      const address = `https://127.0.0.1:${port}`;
      assertRejected(
        stage(address, [], "probe"),
        /Expected an explicit private HTTPS fixture port/,
      );
      writeFileSync(source, sessionWithClaims(claims, address));
      assertRejected(
        stage(source),
        /Expected an explicit private HTTPS fixture port/,
      );
    }

    for (const invalid of [
      { ...claims, exp: String(claims.exp) },
      null,
      { ...claims, exp: claims.exp - 600 },
      { ...claims, exp: claims.exp + 1200 },
    ]) {
      writeFileSync(source, sessionWithClaims(invalid));
      assertRejected(
        stage(source),
        /Invalid or expired private fixture bearer/,
      );
    }

    const validSession = JSON.parse(session);
    await t.test("rejects malformed bearer segments before ADB", () => {
      const [, encoded] = validSession.bearer.split(".");
      for (const bearer of [
        `.${encoded}.placeholder`,
        `synthetic.${encoded}=.placeholder`,
        `synthetic.${encoded}.`,
      ]) {
        writeFileSync(source, JSON.stringify({ ...validSession, bearer }));
        assertRejected(stage(source), /Invalid fixture bearer/);
      }
    });

    await t.test("rejects non-UTF-8 bearer claims before ADB", () => {
      const marker = Buffer.from("ગુજરાતી");
      const bytes = Buffer.from(
        JSON.stringify({ ...claims, note: marker.toString("utf8") }),
      );
      const start = bytes.indexOf(marker);
      assert.notEqual(start, -1);
      bytes[start] = 0xff;
      const bearer = `synthetic.${bytes.toString("base64url")}.placeholder`;
      writeFileSync(source, JSON.stringify({ ...validSession, bearer }));
      assertRejected(stage(source), /Invalid UTF-8 in private fixture bearer/);
    });

    writeFileSync(source, session.padEnd(60001, " "));
    assertRejected(stage(source));

    const growAfterStat = join(directory, "grow-after-stat.mjs");
    const bytesReadLog = join(directory, "bytes-read.log");
    writeFileSync(
      growAfterStat,
      `import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import process from "node:process";
const originalFstat = fs.fstatSync;
const originalRead = fs.readSync;
let sessionFd;
let bytesRead = 0;
fs.fstatSync = (fd) => {
  const metadata = originalFstat(fd);
  sessionFd = fd;
  fs.appendFileSync(${JSON.stringify(source)}, " ".repeat(4096));
  return metadata;
};
fs.readSync = (fd, ...args) => {
  const count = originalRead(fd, ...args);
  if (fd === sessionFd) bytesRead += count;
  return count;
};
process.on("exit", () => {
  fs.writeFileSync(${JSON.stringify(bytesReadLog)}, String(bytesRead));
});
syncBuiltinESMExports();
`,
    );
    writeFileSync(source, session.padEnd(60000, " "));
    assertRejected(stage(source, ["--import", growAfterStat]));
    assert.equal(statSync(source).size, 64096);
    assert.equal(readFileSync(bytesReadLog, "utf8"), "60001");

    writeFileSync(source, session);
    chmodSync(source, 0o640);
    assertRejected(stage(source));
    assertRejected(stage(directory));

    const fifo = join(directory, "session.fifo");
    const created = spawnSync("mkfifo", [fifo], { timeout: 5000 });
    if (created.error?.code === "ENOENT") {
      t.diagnostic("FIFO case skipped because mkfifo is unavailable");
    } else {
      assert.equal(created.status, 0, created.error?.message);
      assertRejected(stage(fifo));
    }
  },
);
