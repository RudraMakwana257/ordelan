import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createConnection, createServer } from "node:net";
import process from "node:process";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { fileURLToPath, URL } from "node:url";

const workerEntry = fileURLToPath(new URL("../dist/main.js", import.meta.url));

function startWorker(t, port) {
  const child = spawn(process.execPath, [workerEntry], {
    env: { ...process.env, ORDELAN_WORKER_HEALTH_PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const closed = once(child, "close");
  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (data) => {
    stderr += data;
  });

  const events = [];
  const lines = createInterface({ input: child.stdout });
  const started = new Promise((resolve) => {
    lines.on("line", (line) => {
      if (!line.startsWith('{"event":')) return;
      const event = JSON.parse(line);
      events.push(event);
      if (event.event === "worker.started") resolve(event);
    });
  });

  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null)
      child.kill("SIGKILL");
    await closed;
  });

  return { child, closed, events, started, stderr: () => stderr };
}

test(
  "the worker responds on loopback and closes the listener on SIGTERM",
  { timeout: 15000 },
  async (t) => {
    const worker = startWorker(t, 0);
    const startup = await Promise.race([
      worker.started,
      worker.closed.then(() => undefined),
    ]);
    assert.ok(startup, worker.stderr());
    assert.ok(Number.isInteger(startup.healthPort) && startup.healthPort > 0);
    const base = `http://127.0.0.1:${startup.healthPort}`;
    for (const target of ["/health/live", "/health/live?probe=local"]) {
      const live = await globalThis.fetch(`${base}${target}`);
      assert.equal(live.status, 200, target);
      assert.equal(live.headers.get("cache-control"), "no-store");
      assert.deepEqual(await live.json(), { status: "ok" });
      const head = await globalThis.fetch(`${base}${target}`, {
        method: "HEAD",
      });
      assert.equal(head.status, live.status, target);
      for (const header of ["cache-control", "content-type"]) {
        assert.equal(head.headers.get(header), live.headers.get(header));
      }
      assert.equal(await head.text(), "");
      const rejected = await globalThis.fetch(`${base}${target}`, {
        method: "POST",
      });
      assert.equal(rejected.status, 405, target);
      assert.equal(rejected.headers.get("cache-control"), "no-store");
      assert.equal(rejected.headers.get("allow"), "GET, HEAD");
    }
    for (const target of ["/health/ready", "/health/liveness?probe=local"]) {
      const missing = await globalThis.fetch(`${base}${target}`);
      assert.equal(missing.status, 404);
      assert.equal(missing.headers.get("cache-control"), "no-store");
    }

    const connection = createConnection({
      host: "127.0.0.1",
      port: startup.healthPort,
    });
    const socketErrors = [];
    connection.on("error", (error) => socketErrors.push(error));
    // events.once() would reject on a reset, even if the socket closes as expected.
    const disconnected = new Promise((resolve) =>
      connection.once("close", resolve),
    );
    t.after(() => connection.destroy());
    await once(connection, "connect");
    // Keep an HTTP request open while the worker is shutting down.
    connection.write("GET /health/live HTTP/1.1\r\nHost: localhost\r\n");

    assert.equal(connection.destroyed, false);
    assert.equal(socketErrors.length, 0);
    assert.equal(worker.child.kill("SIGTERM"), true);
    assert.deepEqual(await worker.closed, [null, "SIGTERM"]);
    await disconnected;
    // Closing a socket with an incomplete request can yield FIN or ECONNRESET.
    for (const error of socketErrors) assert.equal(error.code, "ECONNRESET");
    assert.ok(
      worker.events.some(
        (event) =>
          event.event === "worker.stopped" && event.signal === "SIGTERM",
      ),
    );
    await assert.rejects(globalThis.fetch(`${base}/health/live`));
  },
);

test(
  "invalid or occupied ports fail before reporting worker startup",
  { timeout: 15000 },
  async (t) => {
    const occupied = createServer();
    occupied.listen(0, "127.0.0.1");
    await once(occupied, "listening");
    t.after(
      () =>
        new Promise((resolve, reject) => {
          occupied.close((error) => (error ? reject(error) : resolve()));
        }),
    );

    for (const [port, expectedError] of [
      ["bad-port", /ORDELAN_WORKER_HEALTH_PORT/],
      [occupied.address().port, /EADDRINUSE/],
    ]) {
      const worker = startWorker(t, port);
      assert.deepEqual(await worker.closed, [1, null]);
      assert.match(worker.stderr(), expectedError);
      assert.equal(
        worker.events.some((event) => event.event === "worker.started"),
        false,
      );
    }
  },
);
