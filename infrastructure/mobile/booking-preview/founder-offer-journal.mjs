// Only for a disposable runner's private directory. The journal stores no bearer.
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { link, open, unlink } from "node:fs/promises";

export function createFounderOfferJournal(
  path,
  { origin, founder, partnerId },
) {
  const scope = createHash("sha256")
    .update(JSON.stringify([origin, founder, partnerId]))
    .digest("hex");

  async function read() {
    let file;
    try {
      file = await open(
        path,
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

  async function save(request) {
    const temporary = path + "." + randomUUID();
    const file = await open(temporary, "wx", 0o600);
    try {
      try {
        await file.writeFile(JSON.stringify({ scope, request }));
        await file.sync();
      } finally {
        await file.close();
      }
      // Never replace another preview's pending selection.
      await link(temporary, path);
    } finally {
      await unlink(temporary);
    }
  }

  return { read, save, clear: () => unlink(path) };
}
