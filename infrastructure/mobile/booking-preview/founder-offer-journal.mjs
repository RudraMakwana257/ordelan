// Only for a disposable runner's private directory. The journal stores no bearer.
import { createHash, randomUUID } from "node:crypto";
import { Buffer, isUtf8 } from "node:buffer";
import { constants } from "node:fs";
import { link, open, realpath, unlink } from "node:fs/promises";
import { createServer } from "node:net";
import { basename, dirname, join } from "node:path";

const maxJournalBytes = 2048;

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

  async function acquire() {
    const directory = await realpath(dirname(path));
    const name = join(directory, basename(path));
    const digest = createHash("sha256").update(name).digest();
    // The kernel releases the fixture's lease even if the preview is killed.
    // An occupied port fails closed, including collisions with other services.
    const port = 20_000 + (digest.readUInt32BE() % 10_000);
    const lease = createServer((socket) => socket.destroy());
    await new Promise((resolve, reject) => {
      lease.once("error", reject);
      lease.listen({ host: "127.0.0.1", port, exclusive: true }, () => {
        lease.off("error", reject);
        resolve();
      });
    });
    return () => lease.close();
  }

  function parseRecord(content) {
    const record = JSON.parse(content);
    if (record?.scope !== scope)
      throw new Error("Offer journal belongs to another fixture");
    const request = record.request;
    if (
      request === null ||
      typeof request !== "object" ||
      Array.isArray(request)
    )
      throw new Error("Invalid private offer journal");
    return request;
  }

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
      if (
        !info.isFile() ||
        (info.mode & 0o077) !== 0 ||
        info.size > maxJournalBytes
      )
        throw new Error("Invalid private offer journal");
      // One extra byte detects growth without reading the rest of the file.
      const bytes = Buffer.alloc(maxJournalBytes + 1);
      let length = 0;
      while (length < bytes.length) {
        const { bytesRead } = await file.read(
          bytes,
          length,
          bytes.length - length,
          null,
        );
        if (bytesRead === 0) break;
        length += bytesRead;
      }
      if (length > maxJournalBytes)
        throw new Error("Invalid private offer journal");
      const contents = bytes.subarray(0, length);
      if (!isUtf8(contents)) throw new Error("Invalid private offer journal");
      return parseRecord(contents.toString("utf8"));
    } finally {
      await file.close();
    }
  }

  async function writeRecord(recordPath, request) {
    const content = JSON.stringify({ scope, request });
    if (Buffer.byteLength(content) > maxJournalBytes)
      throw new Error("Invalid private offer journal");
    parseRecord(content);
    await publishPrivateFixture(recordPath, content);
  }

  // Persist the verified result before clearing the uncertain submission.
  const receiptPath = path + ".sent";
  return {
    acquire,
    read: () => readRecord(path),
    save: (request) => writeRecord(path, request),
    readReceipt: () => readRecord(receiptPath),
    recordSent: (request) => writeRecord(receiptPath, request),
    clear: () => unlink(path),
  };
}
