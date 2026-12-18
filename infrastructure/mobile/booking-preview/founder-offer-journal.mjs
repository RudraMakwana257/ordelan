// Only for a disposable runner's private directory. The journal stores no bearer.
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { link, open, unlink } from "node:fs/promises";

export async function publishPrivateFixture(path, content) {
  const temporary = path + "." + randomUUID();
  const file = await open(temporary, "wx", 0o600);
  try {
    try {
      await file.writeFile(content);
      await file.sync();
    } finally {
      await file.close();
    }
    // Publish a complete file and never replace another preview's result.
    await link(temporary, path);
  } finally {
    try {
      await unlink(temporary);
    } catch (error) {
      // The disposable runner removes its private directory at teardown.
      // Cleanup here must not change the result of publication.
      if (error.code !== "ENOENT")
        globalThis.console.warn(
          "Could not remove a disposable preview temporary file.",
        );
    }
  }
}

export function createFounderOfferJournal(
  path,
  { origin, founder, partnerId },
) {
  const scope = createHash("sha256")
    .update(JSON.stringify([origin, founder, partnerId]))
    .digest("hex");

  async function readRecord(recordPath) {
    let file;
    try {
      file = await open(
        recordPath,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
    try {
      const info = await file.stat();
      if (!info.isFile() || (info.mode & 0o077) !== 0 || info.size > 2048)
        throw new Error("Invalid private offer journal");
      const record = JSON.parse(await file.readFile("utf8"));
      if (record?.scope !== scope || !record.request)
        throw new Error("Offer journal belongs to another fixture");
      return record.request;
    } finally {
      await file.close();
    }
  }

  function save(request) {
    return publishPrivateFixture(path, JSON.stringify({ scope, request }));
  }

  // Persist the verified result before clearing the uncertain submission.
  const receiptPath = path + ".sent";
  return {
    read: () => readRecord(path),
    save,
    readReceipt: () => readRecord(receiptPath),
    recordSent: (request) =>
      publishPrivateFixture(receiptPath, JSON.stringify({ scope, request })),
    clear: () => unlink(path),
  };
}
