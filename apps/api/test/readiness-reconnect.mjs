import assert from "node:assert/strict";
import { once } from "node:events";
import { connect, createServer } from "node:net";

// Only forward into this suite's disposable loopback PostgreSQL.
async function createDatabaseLink({ host, port }) {
  assert.equal(host, "127.0.0.1");
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
  let available = true;
  const sockets = new Set();

  function track(socket) {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    return socket;
  }

  const server = createServer((incoming) => {
    const client = track(incoming);
    if (!available) {
      client.destroy();
      return;
    }
    const database = track(connect({ host, port }));
    client.once("close", () => database.destroy());
    database.once("close", () => client.destroy());
    client.pipe(database).pipe(client);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  function disconnect() {
    available = false;
    for (const socket of sockets) socket.destroy();
  }

  return {
    port: server.address().port,
    disconnect,
    reconnect() {
      available = true;
    },
    async close() {
      disconnect();
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}

export async function assertReadinessReconnect({ host, port, startApi }) {
  const link = await createDatabaseLink({ host, port });
  let app;
  const failures = [];
  try {
    app = await startApi(link.port);
    assert.equal((await app.request("/health/ready")).statusCode, 200);

    link.disconnect();
    const outage = await app.request("/health/ready");
    assert.equal(outage.statusCode, 503);
    assert.equal(outage.headers["cache-control"], "no-store");
    const { error } = outage.json();
    assert.match(error.requestId, /.+/);
    assert.deepEqual(error, {
      code: "SERVICE_UNAVAILABLE",
      message: "Service is unavailable",
      requestId: error.requestId,
    });
    const live = await app.request("/health/live");
    assert.equal(live.statusCode, 200);
    assert.deepEqual(live.json(), { status: "ok" });

    link.reconnect();
    const ready = await app.request("/health/ready");
    assert.equal(ready.statusCode, 200);
    assert.deepEqual(ready.json(), { status: "ok" });
  } catch (error) {
    failures.push(error);
  }
  for (const close of [() => app?.close(), () => link.close()]) {
    try {
      await close();
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 1) {
    throw new AggregateError(
      failures,
      "Readiness reconnect check or cleanup failed",
    );
  }
  if (failures.length === 1) throw failures[0];
}
