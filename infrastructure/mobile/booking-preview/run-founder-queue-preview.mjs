// Explicit local operator command. No offer is written until the form is used.
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import process from "node:process";
import { createFounderQueueClient } from "./founder-queue-client.mjs";
import { startFounderQueuePreview } from "./founder-queue-preview.mjs";

try {
  const [, , path] = process.argv;
  if (!path || process.argv.length !== 3)
    throw new Error("Missing session path");
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  let fixture;
  try {
    const info = await file.stat();
    if (!info.isFile() || (info.mode & 0o077) !== 0 || info.size > 8192)
      throw new Error("Expected a private fixture session");
    fixture = JSON.parse(await file.readFile("utf8"));
  } finally {
    await file.close();
  }
  const { origin, server } = await startFounderQueuePreview(
    createFounderQueueClient(fixture),
  );
  globalThis.console.log("Test-only founder preview: " + origin);
  // End with the disposable runner, not with a reusable session or server.
  const timeout = setTimeout(() => server.close(), 5 * 60 * 1000);
  timeout.unref();
  const stop = () => server.close();
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
} catch {
  globalThis.console.error("Could not open the disposable founder preview.");
  process.exitCode = 1;
}
