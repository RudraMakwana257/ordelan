import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { on, once } from "node:events";
import process from "node:process";
import { createInterface } from "node:readline";
import { URL, fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("../dist/main.js", import.meta.url));

export async function startApiProcess(t, overrides = {}) {
  t.signal.throwIfAborted();
  const child = spawn(process.execPath, [entry], {
    env: { ...process.env, ...overrides, ORDELAN_API_PORT: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const closed = new Promise((resolve) =>
    child.once("close", (code, signal) => resolve({ code, signal })),
  );
  async function close() {
    if (child.exitCode === null && child.signalCode === null)
      child.kill("SIGKILL");
    await closed;
  }
  t.after(close);
  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (data) => {
    stderr += data;
  });
  const output = createInterface({ input: child.stdout });
  let poolClosed;
  output.on("line", (line) => {
    if (line.startsWith('{"event":"database_probe_pool_closed",')) {
      poolClosed = line;
    }
  });
  t.after(() => output.close());
  try {
    const lines = on(output, "line", { signal: t.signal, close: ["close"] });
    await once(child, "spawn");
    for await (const [line] of lines) {
      if (line.startsWith('{"event":"api.started",')) {
        const { url } = JSON.parse(line);
        assert.match(url, /^http:\/\/127\.0\.0\.1:[1-9]\d*$/);
        return {
          url,
          close,
          async terminate() {
            assert.equal(child.kill("SIGTERM"), true);
            const status = await closed;
            return { ...status, poolClosed };
          },
        };
      }
    }
  } catch (error) {
    await close();
    throw error;
  }
  await close();
  throw new Error(
    `API exited before reporting its loopback address\n${stderr}`,
  );
}
