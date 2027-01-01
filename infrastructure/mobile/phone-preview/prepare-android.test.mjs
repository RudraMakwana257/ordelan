import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  access,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import test from "node:test";
import { URL } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);

async function assertRejectedBeforePrebuild(prepare, stderr) {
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
    await prepare(ca, app);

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
  await assertRejectedBeforePrebuild(
    (ca) => run("mkfifo", ["-m", "600", ca]),
    /Expected a regular public CA file/,
  );
});

test("Android preparation rejects an oversized CA file without modifying the checkout", async () => {
  await assertRejectedBeforePrebuild(
    (ca) => writeFile(ca, "a".repeat(64 * 1024 + 1)),
    /Public CA file exceeds 64 KiB/,
  );
});

test("a CA file at the read limit still reaches PEM validation", async () => {
  await assertRejectedBeforePrebuild(
    (ca) => writeFile(ca, "a".repeat(64 * 1024)),
    /Expected one public PEM certificate/,
  );
});

test("Android preparation refuses dangling links at generated paths", async (t) => {
  for (const output of [
    "android",
    "app/phone-fixture.local.tsx",
    "app/phone-session.local.ts",
    "app/native-booking-bootstrap.local.ts",
  ]) {
    await t.test(output, async () => {
      await assertRejectedBeforePrebuild(async (ca, app) => {
        const path = join(app, output);
        await mkdir(dirname(path), { recursive: true });
        await symlink(join(app, "missing-output"), path);
        await writeFile(ca, "unused public CA");
      }, /Use a fresh disposable checkout/);
    });
  }
});

async function assertPrebuildFailure(
  t,
  cliSource,
  stderr,
  missingInput = null,
) {
  const root = await mkdtemp(join(tmpdir(), "ordelan-android-prebuild-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const preview = join(root, "infrastructure/mobile/phone-preview");
  const app = join(root, "apps/partner-mobile");
  const entry = join(app, "test-preview");
  const cli = join(app, "node_modules/expo/bin");
  await Promise.all(
    [preview, entry, cli].map((path) => mkdir(path, { recursive: true })),
  );
  const launcher = join(preview, "prepare-android.mjs");
  const ca = join(root, "ca.pem");
  await Promise.all([
    copyFile(new URL("./prepare-android.mjs", import.meta.url), launcher),
    copyFile(
      new URL("./phone-session.ts.template", import.meta.url),
      join(preview, "phone-session.ts.template"),
    ),
    copyFile(
      new URL(
        "../../../apps/partner-mobile/test-preview/entry.tsx",
        import.meta.url,
      ),
      join(entry, "entry.tsx"),
    ),
    writeFile(
      join(app, "app.json"),
      '{"expo":{"android":{"package":"in.ordelan.local.partner"}}}',
    ),
    writeFile(join(app, "package.json"), '{"main":"app/index.tsx"}'),
    writeFile(join(cli, "cli.js"), cliSource),
    run(process.env.ORDELAN_FIXTURE_OPENSSL || "openssl", [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=Ordelan disposable prebuild test CA",
      "-addext",
      "basicConstraints=critical,CA:TRUE",
      "-keyout",
      join(root, "ca-key.pem"),
      "-out",
      ca,
    ]),
  ]);
  await copyFile(
    new URL("./PhoneFixturePackage.kt.template", import.meta.url),
    join(preview, "PhoneFixturePackage.kt.template"),
  );
  if (missingInput === "session") {
    await rm(join(preview, "phone-session.ts.template"));
  } else if (missingInput === "kotlin") {
    await rm(join(preview, "PhoneFixturePackage.kt.template"));
  } else if (missingInput === "expo") {
    await rm(join(cli, "cli.js"));
  }
  await assert.rejects(
    run(process.execPath, [launcher, "partner", ca, "--disposable-checkout"], {
      timeout: 5_000,
    }),
    { code: 1, killed: false, stderr },
  );
  if (missingInput) {
    await assert.rejects(access(join(entry, "phone-fixture.local.tsx")), {
      code: "ENOENT",
    });
    assert.equal(
      await readFile(join(app, "package.json"), "utf8"),
      '{"main":"app/index.tsx"}',
    );
    assert.equal(
      await readFile(join(app, "app.json"), "utf8"),
      '{"expo":{"android":{"package":"in.ordelan.local.partner"}}}',
    );
    await assert.rejects(access(join(entry, "phone-session.local.ts")), {
      code: "ENOENT",
    });
  }
}

test("a missing session template leaves the checkout ready to retry", async (t) => {
  await assertPrebuildFailure(
    t,
    "process.exit(17);",
    /ENOENT.*phone-session\.ts\.template/,
    "session",
  );
});

test("a missing Kotlin template leaves the checkout ready to retry", async (t) => {
  await assertPrebuildFailure(
    t,
    "process.exit(17);",
    /ENOENT.*PhoneFixturePackage\.kt\.template/,
    "kotlin",
  );
});

test("a missing Expo CLI leaves the checkout ready to retry", async (t) => {
  await assertPrebuildFailure(
    t,
    "process.exit(17);",
    /Cannot find module .*expo\/bin\/cli/,
    "expo",
  );
});

test("Android preparation reports Expo's nonzero exit", async (t) => {
  await assertPrebuildFailure(
    t,
    "process.exit(17);",
    /Expo Android generation failed \(exit code 17\); discard this checkout/,
  );
});

test("Android preparation reports the signal that ended Expo", async (t) => {
  await assertPrebuildFailure(
    t,
    'process.kill(process.pid, "SIGTERM");',
    /Expo Android generation failed \(SIGTERM\); discard this checkout/,
  );
});
