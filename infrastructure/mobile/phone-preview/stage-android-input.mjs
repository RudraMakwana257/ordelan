// Supervisory USB handoff for the two disposable Android package IDs only.
// No bearer is placed in the command line, logs, shared storage, or the APK.
import { spawnSync } from "node:child_process";
import { Buffer } from "node:buffer";
import console from "node:console";
import process from "node:process";
import { URL } from "node:url";
import { TextDecoder } from "node:util";
import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readFileSync,
  readSync,
} from "node:fs";

const [role, serial, kind, source, ...extra] = process.argv.slice(2);
if (
  !["customer", "partner"].includes(role) ||
  !/^[\w.:-]+$/.test(serial ?? "") ||
  !["probe", "session", "discard"].includes(kind) ||
  (kind === "discard" ? source !== undefined : !source) ||
  extra.length
)
  throw new Error(
    "Usage: node stage-android-input.mjs {customer|partner} <adb-serial> {probe <HTTPS-loopback-origin>|session <private-fixture-file>|discard}",
  );
const appId = `in.ordelan.local.${role}.phonetest`;
const privateUtf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
function parsePrivateJson(value) {
  try {
    return JSON.parse(value);
  } catch {
    throw new Error("Invalid private fixture JSON");
  }
}
function readPrivateSession(path) {
  const maxBytes = 60000;
  // Inspect and read one open file. Nonblocking open lets us reject a pipe
  // without waiting for a writer on platforms that support it.
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const file = fstatSync(fd);
    if (
      !file.isFile() ||
      file.size > maxBytes ||
      (process.platform !== "win32" && (file.mode & 0o077) !== 0)
    )
      throw new Error("Expected a small owner-private fixture file");
    // Read one extra byte to detect growth after the metadata check.
    const bytes = Buffer.alloc(maxBytes + 1);
    let length = 0;
    while (length < bytes.length) {
      const count = readSync(fd, bytes, length, bytes.length - length, null);
      if (count === 0) break;
      length += count;
    }
    if (length > maxBytes)
      throw new Error("Expected a small owner-private fixture file");
    let sessionText;
    try {
      // Preserve a leading BOM so the JSON parser still rejects it.
      sessionText = privateUtf8.decode(bytes.subarray(0, length));
    } catch {
      throw new Error("Invalid UTF-8 in private fixture file");
    }
    return parsePrivateJson(sessionText);
  } finally {
    closeSync(fd);
  }
}
function origin(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Invalid private loopback origin");
  }
  if (
    url.protocol !== "https:" ||
    url.hostname !== "127.0.0.1" ||
    !url.port ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error("Expected explicit private HTTPS loopback origin");
  // Port zero cannot be dialed, and the two Metro ports are reserved.
  if (["0", "8081", "8082"].includes(url.port))
    throw new Error(
      "Expected an explicit private HTTPS fixture port distinct from Metro",
    );
  return url.origin;
}
const fixture = parsePrivateJson(
  readFileSync(
    new URL(
      "../../../packages/contracts/staging-booking-fixture.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
if (fixture.scope !== "synthetic-isolated-only")
  throw new Error("Unexpected fixture scope");
let payload;
if (kind === "probe") {
  payload = { kind, role, origin: origin(source) };
} else if (kind === "session") {
  // Only the known signed synthetic fixture format may be staged. The API,
  // not this unverified local JWT read, establishes actual authorization.
  const session = readPrivateSession(source);
  if (
    !session ||
    typeof session !== "object" ||
    typeof session.bearer !== "string" ||
    typeof session.key !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(session.key) ||
    session.loseFirstResponse === true ||
    (role === "customer"
      ? typeof session.scope !== "string" ||
        !session.scope.startsWith("ordelan-simulator:") ||
        !session.fixture ||
        session.fixture.serviceId !== fixture.serviceId ||
        session.fixture.slotId !== fixture.slotId
      : session.serviceId !== fixture.serviceId)
  )
    throw new Error("Invalid synthetic role session");
  const sessionOrigin = origin(session.origin);
  const pieces = session.bearer.split(".");
  if (pieces.length !== 3 || pieces.some((piece) => !/^[\w-]+$/.test(piece)))
    throw new Error("Invalid fixture bearer");
  let claimsText;
  try {
    claimsText = privateUtf8.decode(Buffer.from(pieces[1], "base64url"));
  } catch {
    throw new Error("Invalid UTF-8 in private fixture bearer");
  }
  const claims = parsePrivateJson(claimsText);
  if (typeof claims?.exp !== "number")
    throw new Error("Invalid or expired private fixture bearer");
  const expiry = claims.exp * 1000;
  const now = Date.now();
  if (
    claims.iss !== "https://ordelan-simulator-fixture.invalid/auth/v1" ||
    claims.aud !== "authenticated" ||
    claims.aal !== "aal1" ||
    !Number.isSafeInteger(expiry) ||
    expiry <= now ||
    expiry - now > 20 * 60 * 1000
  )
    throw new Error("Invalid or expired private fixture bearer");
  payload = {
    kind,
    role,
    origin: sessionOrigin,
    expiresAt: expiry,
    payload: {
      origin: sessionOrigin,
      bearer: session.bearer,
      key: session.key,
      ...(session.executionEnabled === true ? { executionEnabled: true } : {}),
      ...(role === "customer"
        ? {
            scope: session.scope,
            fixture: { serviceId: fixture.serviceId, slotId: fixture.slotId },
          }
        : { serviceId: fixture.serviceId }),
    },
  };
}
const input =
  payload === undefined
    ? undefined
    : Buffer.from(JSON.stringify(payload), "utf8");
if (input && input.length > 65536) throw new Error("Private input too large");
function adb(args, bytes) {
  const result = spawnSync("adb", ["-s", serial, ...args], {
    input: bytes,
    stdio: [bytes ? "pipe" : "ignore", "pipe", "pipe"],
    timeout: 15000,
  });
  if (result.status !== 0)
    throw new Error(
      "Selected Android private handoff failed; inspect device/USB connection without exposing credentials",
    );
  return result.stdout.toString("utf8").trim();
}
if (adb(["get-state"]) !== "device")
  throw new Error("Selected ADB device unavailable");
// Never stop or access the stock applications. run-as must succeed for the
// private debug ID; the private app owns no-backup storage and consumption.
adb(["shell", "-T", `run-as ${appId} id`]);
adb(["shell", "-T", `am force-stop ${appId}`]);
// ADB shells use a single quoted command. No user-provided content is
// interpolated in the shell script; payload bytes travel over stdin only.
const quote = (value) => `'${value.replaceAll("'", `'"'"'`)}'`;
if (kind === "discard") {
  const script =
    "if [ -d no_backup ]; then cd no_backup && rm -f -- ordelan-handoff.json ordelan-handoff.consuming .ordelan-input.*; fi";
  adb(["shell", "-T", `run-as ${appId} sh -c ${quote(script)}`]);
  console.log(
    `Discarded only private ${role} pending handoff; booking recovery data untouched.`,
  );
} else {
  const script = `umask 077; mkdir -p no_backup && cd no_backup && test ! -e ordelan-handoff.json && test ! -e ordelan-handoff.consuming || exit 1; temp=$(mktemp .ordelan-input.XXXXXX) || exit 1; trap 'rm -f "$temp"' EXIT; cat > "$temp" && ln "$temp" ordelan-handoff.json`;
  adb(["shell", "-T", `run-as ${appId} sh -c ${quote(script)}`], input);
  console.log(
    `Staged private ${role} ${kind} input; launch the designated Test app when ready.`,
  );
}
