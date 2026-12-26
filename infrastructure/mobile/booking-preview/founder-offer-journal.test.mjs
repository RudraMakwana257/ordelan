import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createFounderOfferJournal } from "./founder-offer-journal.mjs";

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
