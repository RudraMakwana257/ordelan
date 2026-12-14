import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { on, once } from "node:events";
import process from "node:process";
import { createInterface } from "node:readline";
import test from "node:test";
import { URL, fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("../dist/main.js", import.meta.url));

async function startApi(t) {
  const child = spawn(process.execPath, [entry], {
    env: { ...process.env, ORDELAN_API_PORT: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const closed = new Promise((resolve) => child.once("close", resolve));
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null)
      child.kill("SIGKILL");
    await closed;
  });
  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (data) => {
    stderr += data;
  });
  const output = createInterface({ input: child.stdout });
  t.after(() => output.close());
  const lines = on(output, "line", { signal: t.signal, close: ["close"] });
  await once(child, "spawn");
  for await (const [line] of lines) {
    if (line.startsWith('{"event":"api.started",')) return JSON.parse(line).url;
  }
  throw new Error(
    `API exited before reporting its loopback address\n${stderr}`,
  );
}

test(
  "two local API processes can listen on separate ephemeral loopback ports",
  { timeout: 15_000 },
  async (t) => {
    const addresses = await Promise.all([startApi(t), startApi(t)]);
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
