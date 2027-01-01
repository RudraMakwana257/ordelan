import assert from "node:assert/strict";
import console from "node:console";
import { once } from "node:events";
import process from "node:process";
import { PgBoss } from "pg-boss";
import {
  applyEffect,
  bossOptions,
  queue,
  workerConnection,
} from "./fixture.mjs";

const [port, schema, mode] = process.argv.slice(2);
assert.match(schema, /^t14_[0-9a-f]{32}$/);
assert.ok(mode === "interrupt" || mode === "recover");
const config = workerConnection(Number(port));
const boss = new PgBoss(bossOptions(config, schema));

function fail(error) {
  console.error(error);
  process.exit(1);
}

boss.on("error", fail);
await boss.start();
const shutdown = new globalThis.AbortController();
async function stopWorker() {
  if (shutdown.signal.aborted) return;
  shutdown.abort();
  try {
    await boss.stop({ graceful: true, timeout: 5000 });
    if (process.connected) process.disconnect();
  } catch (error) {
    fail(error);
  }
}
process.once("SIGTERM", stopWorker);
process.once("disconnect", stopWorker);

async function registerWorker() {
  if (mode === "recover") {
    const command = once(process, "message", { signal: shutdown.signal });
    process.send("ready");
    const [message] = await command;
    assert.equal(message, "supervise");
    await boss.supervise(queue);
  }
  if (shutdown.signal.aborted) return;
  await boss.work(queue, async ([job]) => {
    const applied = await applyEffect(config, schema, job.data.eventId);
    process.send({ jobId: job.id, applied });
    if (mode === "interrupt") {
      // Hold the handler open after COMMIT so the parent can kill it before acknowledgement.
      await new Promise(() => {});
    }
    return { applied };
  });
  if (mode === "interrupt" && !shutdown.signal.aborted) process.send("ready");
}

try {
  if (process.connected) await registerWorker();
  else await stopWorker();
} catch (error) {
  if (!shutdown.signal.aborted || error?.code !== "ABORT_ERR") throw error;
}
