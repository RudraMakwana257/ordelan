import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { Agent, get } from "node:http";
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

test(
  "an occupied API port triggers cleanup and leaves the original listener healthy",
  { timeout: 15_000 },
  async (t) => {
    const api = await startApiProcess(t);
    const port = Number(new URL(api.url).port);
    const result = spawnSync(process.execPath, [entry], {
      env: { ...process.env, ORDELAN_API_PORT: String(port) },
      encoding: "utf8",
      timeout: 5_000,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1, result.stderr);
    const { stderr, stdout } = result;
    assert.match(stderr, /EADDRINUSE/);
    assert.ok(
      stderr
        .split("\n")
        .includes(JSON.stringify({ event: "api.listen_failed", port })),
      stderr,
    );
    assert.doesNotMatch(stdout, /api\.started/);

    const live = await globalThis.fetch(`${api.url}/health/live`, {
      signal: t.signal,
    });
    assert.equal(live.status, 200);
    assert.deepEqual(await live.json(), { status: "ok" });
  },
);

test(
  "the API closes its readiness pool and keep-alive socket on SIGTERM",
  { timeout: 15_000 },
  async (t) => {
    const api = await startApiProcess(t);
    const agent = new Agent({ keepAlive: true });
    t.after(() => agent.destroy());
    const url = `${api.url}/health/live`;
    const responseRequest = get(url, { agent, signal: t.signal });
    const [response] = await once(responseRequest, "response");
    const socket = response.socket;
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers.connection, "keep-alive");
    const responseEnded = once(response, "end");
    response.resume();
    await responseEnded;
    assert.equal(socket.destroyed, false);

    const disconnected = once(socket, "close", { signal: t.signal });
    const [shutdown] = await Promise.all([api.terminate(), disconnected]);
    assert.equal(shutdown.code, null);
    assert.equal(shutdown.signal, "SIGTERM");
    assert.deepEqual(JSON.parse(shutdown.poolClosed), {
      event: "database_probe_pool_closed",
      signal: "SIGTERM",
    });
    await assert.rejects(
      globalThis.fetch(url, { signal: t.signal }),
      (error) => error.cause?.code === "ECONNREFUSED",
    );
  },
);
