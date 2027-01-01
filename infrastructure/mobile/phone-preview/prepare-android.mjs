// Prepares a disposable checkout, never the normal release application.
import { Buffer } from "node:buffer";
import { spawnSync } from "node:child_process";
import console from "node:console";
import process from "node:process";
import { X509Certificate } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath, URL } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = resolve(here, "../../..");
const roles = {
  customer: {
    id: "in.ordelan.local.customer",
    label: "Ordelan Customer Test",
    port: 8081,
  },
  partner: {
    id: "in.ordelan.local.partner",
    label: "Ordelan Partner Test",
    port: 8082,
  },
};
const [role, caPath, confirmation, ...extra] = process.argv.slice(2);
if (
  !Object.hasOwn(roles, role ?? "") ||
  !caPath ||
  confirmation !== "--disposable-checkout" ||
  extra.length
) {
  throw new Error(
    "Usage: node prepare-android.mjs {customer|partner} <public-CA.pem> --disposable-checkout",
  );
}
const { id, label, port } = roles[role];
const appId = `${id}.phonetest`;
const app = join(root, "apps", `${role}-mobile`);
const configPath = join(app, "app.json");
const packagePath = join(app, "package.json");
const appConfig = JSON.parse(readFileSync(configPath, "utf8"));
const manifest = JSON.parse(readFileSync(packagePath, "utf8"));
const android = join(app, "android");
const entryDir = join(app, role === "customer" ? "app" : "test-preview");
const entry = join(entryDir, "phone-fixture.local.tsx");
const session = join(entryDir, "phone-session.local.ts");
if (
  appConfig.expo.android.package !== id ||
  manifest.main !== "app/index.tsx" ||
  [
    android,
    entry,
    session,
    join(entryDir, "native-booking-bootstrap.local.ts"),
  ].some((path) => lstatSync(path, { throwIfNoEntry: false }) !== undefined)
)
  throw new Error(
    "Use a fresh disposable checkout with the original application configuration",
  );

// Only accept one short-lived self-signed public CA certificate, not a key or
// a trust bundle. The operator retains its private key outside the checkout.
function readPublicCa(path) {
  // A FIFO must not block before we can check the opened file type.
  const file = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    if (!fstatSync(file).isFile())
      throw new Error("Expected a regular public CA file");
    // A single public certificate needs little space. Bound the read even if
    // the regular file grows after it was opened.
    const bytes = Buffer.alloc(64 * 1024 + 1);
    let length = 0;
    while (length < bytes.length) {
      const count = readSync(file, bytes, length, bytes.length - length, null);
      if (count === 0) return bytes.toString("utf8", 0, length).trim();
      length += count;
    }
    throw new Error("Public CA file exceeds 64 KiB");
  } finally {
    closeSync(file);
  }
}

const pem = readPublicCa(resolve(caPath));
if (
  !/^-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----$/.test(
    pem,
  )
)
  throw new Error("Expected one public PEM certificate");
const ca = new X509Certificate(pem);
const now = Date.now();
const validFrom = Date.parse(ca.validFrom);
const validTo = Date.parse(ca.validTo);
if (
  !ca.ca ||
  !ca.checkIssued(ca) ||
  !ca.verify(ca.publicKey) ||
  !(validFrom <= now && now < validTo) ||
  validTo - validFrom > 26 * 60 * 60 * 1000
)
  throw new Error("Expected an active short-lived self-signed private test CA");

function replaceOnce(source, from, to) {
  const first = source.indexOf(from);
  if (first < 0 || source.indexOf(from, first + from.length) >= 0)
    throw new Error(
      "Unexpected source template; review the current revision before preparing phone builds",
    );
  return source.slice(0, first) + to + source.slice(first + from.length);
}
function write(path, content) {
  writeFileSync(path, content, { encoding: "utf8", flag: "wx" });
}
function edit(path, from, to) {
  writeFileSync(path, replaceOnce(readFileSync(path, "utf8"), from, to));
}
function json(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

const support = join(here, "../booking-preview");
let source;
let customerSources;
if (role === "customer") {
  source = readFileSync(join(support, "native-booking-entry.tsx"), "utf8");
  source = replaceOnce(
    source,
    'const sessionKey = "ordelan:ci:one-time-booking-session";',
    'import { readPhoneSession } from "./phone-session.local";',
  );
  source = replaceOnce(
    source,
    "read: () => AsyncStorage.getItem(sessionKey),\n    consume: () => AsyncStorage.removeItem(sessionKey),",
    'read: () => readPhoneSession("customer"),\n    consume: async () => {}, // Native handoff already consumed the private input.',
  );
  // The physical synthetic fixture must never open a real emergency dialer.
  const cataloguePath = join(entryDir, "catalogue-preview.tsx");
  customerSources = {
    cataloguePath,
    catalogue: replaceOnce(
      readFileSync(cataloguePath, "utf8"),
      "<SafetyHelp storage={AsyncStorage} />",
      "<SafetyHelp storage={AsyncStorage} guidanceOnly />",
    ),
    bootstrap: readFileSync(
      join(support, "native-booking-bootstrap.ts"),
      "utf8",
    ),
  };
} else {
  source = readFileSync(join(entryDir, "entry.tsx"), "utf8");
  source = replaceOnce(
    source,
    'import AsyncStorage from "@react-native-async-storage/async-storage";',
    'import { readPhoneSession } from "./phone-session.local";',
  );
  source = replaceOnce(
    source,
    'const sessionKey = "ordelan:ci:one-time-partner-offer-session";\nconst readSession = createOneTimeSessionReader(\n  () => AsyncStorage.getItem(sessionKey),\n  () => AsyncStorage.removeItem(sessionKey),\n);',
    'const readSession = createOneTimeSessionReader(\n  () => readPhoneSession("partner"),\n  async () => {}, // Native handoff already consumed the private input.\n);',
  );
}
const sessionSource = readFileSync(
  join(here, "phone-session.ts.template"),
  "utf8",
);
const kotlinTemplate = readFileSync(
  join(here, "PhoneFixturePackage.kt.template"),
  "utf8",
);
const expoCli = createRequire(packagePath).resolve("expo/bin/cli");

if (customerSources) {
  writeFileSync(customerSources.cataloguePath, customerSources.catalogue);
  write(
    join(entryDir, "native-booking-bootstrap.local.ts"),
    customerSources.bootstrap,
  );
}
write(entry, source);
write(session, sessionSource);
appConfig.expo.name = label;
appConfig.expo.android.package = appId;
appConfig.expo.platforms = ["android"];
manifest.main = `${role === "customer" ? "app" : "test-preview"}/phone-fixture.local.tsx`;
json(configPath, appConfig);
json(packagePath, manifest);

const result = spawnSync(
  process.execPath,
  [expoCli, "prebuild", "--platform", "android", "--no-install"],
  {
    cwd: app,
    stdio: "inherit",
    env: { ...process.env, EXPO_NO_TELEMETRY: "1", EXPO_OFFLINE: "1" },
  },
);
if (result.error)
  throw new Error(
    "Could not launch Expo Android generation; discard this checkout",
    { cause: result.error },
  );
if (result.status !== 0) {
  const outcome = result.signal ?? `exit code ${result.status}`;
  throw new Error(
    `Expo Android generation failed (${outcome}); discard this checkout`,
  );
}

const androidApp = join(android, "app");
const kotlinDir = join(androidApp, "src/main/java", ...appId.split("."));
const kotlin = kotlinTemplate
  .replaceAll("__PACKAGE__", "`in`" + appId.slice(2))
  .replaceAll("__APP_ID__", appId)
  .replaceAll("__ROLE__", role);
write(join(kotlinDir, "PhoneFixturePackage.kt"), kotlin);
edit(
  join(kotlinDir, "MainApplication.kt"),
  "// add(MyReactNativePackage())",
  "if (BuildConfig.DEBUG) add(PhoneFixturePackage())",
);
edit(
  join(kotlinDir, "MainApplication.kt"),
  "    loadReactNative(this)",
  "    if (BuildConfig.DEBUG) configurePrivatePhoneNetwork()\n    loadReactNative(this)",
);
edit(
  join(androidApp, "src/main/AndroidManifest.xml"),
  'android:allowBackup="true"',
  'android:allowBackup="false" android:fullBackupContent="false"',
);
const debug = join(androidApp, "src/debug");
edit(
  join(debug, "AndroidManifest.xml"),
  'android:usesCleartextTraffic="true"',
  'android:usesCleartextTraffic="false" android:networkSecurityConfig="@xml/ordelan_private_network"',
);
mkdirSync(join(debug, "res/raw"), { recursive: true });
mkdirSync(join(debug, "res/xml"), { recursive: true });
write(join(debug, "res/raw/ordelan_phone_test_ca.pem"), `${pem}\n`);
write(
  join(debug, "res/xml/ordelan_private_network.xml"),
  `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false">
    <trust-anchors><certificates src="@raw/ordelan_phone_test_ca" /></trust-anchors>
  </base-config>
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">localhost</domain>
    <domain includeSubdomains="false">127.0.0.1</domain>
    <trust-anchors><certificates src="@raw/ordelan_phone_test_ca" /></trust-anchors>
  </domain-config>
</network-security-config>
`,
);
edit(
  join(android, "gradle.properties"),
  "EX_DEV_CLIENT_NETWORK_INSPECTOR=true",
  "EX_DEV_CLIENT_NETWORK_INSPECTOR=false",
);
const gradleProperties = join(android, "gradle.properties");
if (
  readFileSync(gradleProperties, "utf8").includes("reactNativeDevServerPort=")
)
  throw new Error("Unexpected Metro port override");
writeFileSync(
  gradleProperties,
  `${readFileSync(gradleProperties, "utf8")}\nreactNativeDevServerPort=${port}\n`,
);
console.log(
  `Prepared ${appId} for Metro port ${port}; CA SHA-256 ${ca.fingerprint256}.`,
);
console.log(
  "Build only :app:assembleDebug and inspect the signed APK identity, debug-only trust and native port. No APK or device verification was performed by this script.",
);
