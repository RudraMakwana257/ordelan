// Explicit local operator command. No offer is written until the form is used.
import { constants } from "node:fs";
import { open, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import process from "node:process";
import { setTimeout } from "node:timers";
import { createFounderQueueClient } from "./founder-queue-client.mjs";
import { createFounderOfferJournal } from "./founder-offer-journal.mjs";
import { startFounderQueuePreview } from "./founder-queue-preview.mjs";

try {
  const [, , path] = process.argv;
  if (!path || process.argv.length !== 3 || !process.stdout.isTTY)
    throw new Error("Missing session path");
  const directory = dirname(path);
  const location = await stat(directory);
  if (!location.isDirectory() || (location.mode & 0o077) !== 0)
    throw new Error("Expected a private disposable fixture directory");
  // Opening a pipe must not block before the descriptor's type is checked.
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  let fixture;
  try {
    const info = await file.stat();
    if (!info.isFile() || (info.mode & 0o077) !== 0 || info.size > 8192)
      throw new Error("Expected a private fixture session");
    fixture = JSON.parse(await file.readFile("utf8"));
  } finally {
    await file.close();
  }
  const { origin, server, accessCode } = await startFounderQueuePreview(
    createFounderQueueClient(fixture),
    createFounderOfferJournal(
      join(directory, "founder-preview-offer.json"),
      fixture,
    ),
  );
  globalThis.console.log("Test-only founder preview: " + origin);
  globalThis.console.log(
    "Username: founder; one-run access code: " + accessCode,
  );
  // End with the disposable runner, not with a reusable session or server.
  const timeout = setTimeout(() => server.close(), 5 * 60 * 1000);
  timeout.unref();
  const stop = () => server.close();
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
} catch (error) {
  globalThis.console.error(
    error?.code === "EADDRINUSE"
      ? `The founder preview could not reserve loopback port ${error.port}. Close the previous preview or free the port, then reopen the same fixture.`
      : "Could not open the disposable founder preview.",
  );
  process.exitCode = 1;
}
