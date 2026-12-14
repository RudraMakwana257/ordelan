import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import process from "node:process";
import test from "node:test";
import { URL, fileURLToPath } from "node:url";

import { startApiProcess } from "./start-api-process.mjs";

const entry = fileURLToPath(new URL("../dist/main.js", import.meta.url));

test(
  "two local API processes can listen on separate ephemeral loopback ports",
  { timeout: 15_000 },
  async (t) => {
    const processes = await Promise.all([
      startApiProcess(t),
      startApiProcess(t),
    ]);
    const addresses = processes.map(({ url }) => url);
    assert.notEqual(addresses[0], addresses[1]);
    for (const address of addresses) {
      assert.match(address, /^http:\/\/127\.0\.0\.1:[1-9]\d*$/);
      const response = await globalThis.fetch(`${address}/health/live`, {
        signal: t.signal,
      });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { status: "ok" });
    }
  },
);

test("the API rejects invalid local ports before startup", () => {
  for (const value of ["", "1e3", "-1", "65536"]) {
    const result = spawnSync(process.execPath, [entry], {
      env: { ...process.env, ORDELAN_API_PORT: value },
      encoding: "utf8",
      timeout: 5_000,
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /ORDELAN_API_PORT must be an integer/);
    assert.doesNotMatch(result.stdout, /api\.started/);
  }
});
