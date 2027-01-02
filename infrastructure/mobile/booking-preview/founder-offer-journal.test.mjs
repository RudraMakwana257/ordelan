import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createFounderOfferJournal } from "./founder-offer-journal.mjs";

test("the founder journal rejects malformed UTF-8 in pending and sent records", async (t) => {
  const directory = await fs.mkdtemp(join(tmpdir(), "ordelan-journal-utf8-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const path = join(directory, "offer.json");
  const journal = createFounderOfferJournal(path, {
    origin: "https://127.0.0.1:18443",
    founder: "synthetic-founder",
    partnerId: "synthetic-partner",
  });
  const request = { note: "synthetic café" };
  await journal.save(request);
  await journal.recordSent(request);

  for (const [file, read] of [
    [path, journal.read],
    [path + ".sent", journal.readReceipt],
  ]) {
    assert.deepEqual(await read(), request);
    const bytes = await fs.readFile(file);
    const position = bytes.indexOf("é");
    assert.notEqual(position, -1);
    bytes[position] = 0xff;
    await fs.writeFile(file, bytes);
    await assert.rejects(read(), /Invalid private offer journal/);
  }
});

test("the founder journal only publishes records its reader can reopen", async (t) => {
  const overhead = Buffer.byteLength(
    JSON.stringify({ scope: "0".repeat(64), request: { note: "" } }),
  );
  const capacity = 2048 - overhead;
  const note = "é".repeat(Math.floor(capacity / 2)) + "x".repeat(capacity % 2);
  const exact = { note };
  const oversized = { note: note + "x" };
  for (const [write, read] of [
    ["save", "read"],
    ["recordSent", "readReceipt"],
  ]) {
    await t.test(write, async (t) => {
      const directory = await fs.mkdtemp(
        join(tmpdir(), "ordelan-journal-write-"),
      );
      t.after(() => fs.rm(directory, { recursive: true, force: true }));
      const journal = createFounderOfferJournal(join(directory, "offer.json"), {
        origin: "https://127.0.0.1:18443",
        founder: "synthetic-founder",
        partnerId: "synthetic-partner",
      });
      await assert.rejects(
        journal[write](oversized),
        /Invalid private offer journal/,
      );
      for (const request of [
        undefined,
        null,
        [],
        "synthetic",
        { toJSON: () => false },
      ]) {
        await assert.rejects(
          journal[write](request),
          /Invalid private offer journal/,
        );
      }
      assert.deepEqual(await fs.readdir(directory), []);
      await journal[write](exact);
      assert.deepEqual(await journal[read](), exact);
    });
  }
});

test("the founder journal caps reads even if an open file grows", async (t) => {
  const directory = await fs.mkdtemp(join(tmpdir(), "ordelan-journal-cap-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const path = join(directory, "offer.json");
  const journal = createFounderOfferJournal(path, {
    origin: "https://127.0.0.1:18443",
    founder: "synthetic-founder",
    partnerId: "synthetic-partner",
  });
  const request = { key: "synthetic-request" };
  await journal.save(request);
  await journal.recordSent(request);
  assert.deepEqual(await journal.read(), request);
  assert.deepEqual(await journal.readReceipt(), request);

  const open = fs.open;
  let bytesRead = 0;
  const mock = t.mock.method(fs, "open", async (...args) => {
    const file = await open(...args);
    const stat = file.stat.bind(file);
    const read = file.read.bind(file);
    file.stat = async () => {
      const info = await stat();
      await fs.appendFile(path, " ".repeat(4096));
      return info;
    };
    file.read = async (...readArgs) => {
      const result = await read(...readArgs);
      bytesRead += result.bytesRead;
      return result;
    };
    return file;
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(journal.read(), /Invalid private offer journal/);
    assert.equal(bytesRead, 2049);
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
});
