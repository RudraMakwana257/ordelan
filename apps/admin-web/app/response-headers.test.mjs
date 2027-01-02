import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { on, once } from "node:events";
import process from "node:process";
import { createInterface } from "node:readline";
import test from "node:test";
import { URL, fileURLToPath } from "node:url";

async function startAdmin(t) {
  const cli = fileURLToPath(import.meta.resolve("next/dist/bin/next"));
  const server = spawn(
    process.execPath,
    [cli, "start", "--hostname", "127.0.0.1", "--port", "0"],
    {
      cwd: new URL("../", import.meta.url),
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const closed = new Promise((resolve) => server.once("close", resolve));
  t.after(async () => {
    if (server.exitCode === null && server.signalCode === null) {
      server.kill("SIGKILL");
    }
    await closed;
  });

  let diagnostics = "";
  server.stderr.setEncoding("utf8").on("data", (chunk) => {
    diagnostics += chunk;
  });
  const output = createInterface({ input: server.stdout });
  t.after(() => output.close());
  const lines = on(output, "line", { signal: t.signal, close: ["close"] });

  await once(server, "spawn");
  for await (const [line] of lines) {
    const url = /Local:\s+(http:\/\/127\.0\.0\.1:[1-9]\d*)\b/.exec(line)?.[1];
    if (url) return url;
  }
  throw new Error(
    `Admin server did not publish its loopback URL\n${diagnostics}`,
  );
}

test(
  "the built admin app omits its framework header and sends noindex directives",
  { timeout: 15_000 },
  async (t) => {
    const base = await startAdmin(t);
    for (const [method, path, status] of [
      ["GET", "/", 200],
      ["HEAD", "/", 200],
      ["GET", "/missing-admin-page", 404],
    ]) {
      const response = await globalThis.fetch(new URL(path, base), {
        method,
        redirect: "manual",
        signal: t.signal,
      });
      const body = await response.text();
      const request = `${method} ${path}`;
      assert.equal(response.status, status, request);
      assert.equal(response.headers.get("x-powered-by"), null, request);
      assert.equal(
        response.headers.get("x-robots-tag"),
        "noindex, nofollow",
        request,
      );
      if (method === "GET" && path === "/")
        assert.match(body, /Access required/);
    }
  },
);
