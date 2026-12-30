import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import test from "node:test";
import { URL } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);

async function assertRejectedCa(prepare, stderr) {
  const root = await mkdtemp(join(tmpdir(), "ordelan-android-ca-"));
  try {
    const preview = join(root, "infrastructure/mobile/phone-preview");
    const app = join(root, "apps/customer-mobile");
    await mkdir(preview, { recursive: true });
    await mkdir(app, { recursive: true });
    const launcher = join(preview, "prepare-android.mjs");
    await copyFile(new URL("./prepare-android.mjs", import.meta.url), launcher);
    const config =
      '{"expo":{"android":{"package":"in.ordelan.local.customer"}}}';
    const manifest = '{"main":"app/index.tsx"}';
    await writeFile(join(app, "app.json"), config);
    await writeFile(join(app, "package.json"), manifest);
    const ca = join(root, "ca.pem");
    await prepare(ca);

    await assert.rejects(
      run(
        process.execPath,
        [launcher, "customer", ca, "--disposable-checkout"],
        {
          timeout: 2_000,
        },
      ),
      { code: 1, killed: false, stderr },
    );
    assert.equal(await readFile(join(app, "app.json"), "utf8"), config);
    assert.equal(await readFile(join(app, "package.json"), "utf8"), manifest);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("Android preparation promptly rejects a CA pipe without modifying the checkout", async () => {
  await assertRejectedCa(
    (ca) => run("mkfifo", ["-m", "600", ca]),
    /Expected a regular public CA file/,
  );
});

test("Android preparation rejects an oversized CA file without modifying the checkout", async () => {
  await assertRejectedCa(
    (ca) => writeFile(ca, "a".repeat(64 * 1024 + 1)),
    /Public CA file exceeds 64 KiB/,
  );
});

test("a CA file at the read limit still reaches PEM validation", async () => {
  await assertRejectedCa(
    (ca) => writeFile(ca, "a".repeat(64 * 1024)),
    /Expected one public PEM certificate/,
  );
});
