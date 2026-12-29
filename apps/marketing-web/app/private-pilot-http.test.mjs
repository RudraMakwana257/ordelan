import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { on, once } from "node:events";
import process from "node:process";
import { createInterface } from "node:readline";
import test from "node:test";
import { URL, fileURLToPath } from "node:url";

async function startSite(t) {
  const nextCli = fileURLToPath(import.meta.resolve("next/dist/bin/next"));
  const site = spawn(
    process.execPath,
    [nextCli, "start", "--hostname", "127.0.0.1", "--port", "0"],
    {
      cwd: new URL("../", import.meta.url),
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const closed = new Promise((resolve) => site.once("close", resolve));
  t.after(async () => {
    if (site.exitCode === null && site.signalCode === null)
      site.kill("SIGKILL");
    await closed;
  });

  let diagnostics = "";
  site.stderr.setEncoding("utf8").on("data", (chunk) => {
    diagnostics += chunk;
  });
  const output = createInterface({ input: site.stdout });
  t.after(() => output.close());

  const lines = on(output, "line", { signal: t.signal, close: ["close"] });
  await once(site, "spawn");
  for await (const [line] of lines) {
    const url = /Local:\s+(http:\/\/127\.0\.0\.1:[1-9]\d*)\b/.exec(line)?.[1];
    if (url) return url;
  }
  throw new Error(`Next.js did not publish its loopback URL\n${diagnostics}`);
}

function assertFragmentLinks(html) {
  for (const [, href] of html.matchAll(/<a(?=\s)[^>]*?\shref="([^"]*)"/gi)) {
    assert.match(href, /^#/, "Pilot links should stay on the holding page");
  }
}

test("the homepage link check covers href-first anchors", () => {
  assertFragmentLinks('<a href="#main-content">Skip to content</a>');
  assertFragmentLinks('<a class="brand" href="#main-content">Ordelan</a>');
  assert.throws(
    () => assertFragmentLinks('<a href="https://example.test">Book</a>'),
    /Pilot links should stay on the holding page/,
  );
});

test(
  "the built pilot page publishes noindex and keeps acquisition closed",
  { timeout: 15_000 },
  async (t) => {
    const base = await startSite(t);
    const home = await globalThis.fetch(`${base}/`, { signal: t.signal });
    assert.equal(home.status, 200);
    assert.equal(home.headers.get("x-robots-tag"), "noindex, nofollow");
    const head = await globalThis.fetch(`${base}/`, {
      method: "HEAD",
      signal: t.signal,
    });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("x-robots-tag"), "noindex, nofollow");
    assert.equal(await head.text(), "");

    const missing = await globalThis.fetch(`${base}/unknown-pilot-route`, {
      signal: t.signal,
    });
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.get("x-robots-tag"), "noindex, nofollow");
    assert.match(home.headers.get("content-type"), /^text\/html\b/i);
    const html = await home.text();
    const robots = /<meta name="robots" content="([^"]+)"\s*\/?\s*>/i.exec(
      html,
    );
    assert.ok(robots, "The homepage should publish a robots meta tag");
    const directives = robots[1]
      .split(",")
      .map((directive) => directive.trim());
    assert.deepEqual(
      new Set(directives),
      new Set(["noindex", "nofollow", "nocache"]),
    );
    assert.match(html, /Booking is not available on this website\./);
    assert.doesNotMatch(html, /<(?:form|input|textarea|select)\b/i);
    assertFragmentLinks(html);
    const firstLink = /<a(?=\s)[^>]*>[^<]*<\/a>/i.exec(html)?.[0];
    assert.match(firstLink ?? "", /href="#main-content"/);
    assert.match(firstLink ?? "", />Skip to main content<\/a>/);
    assert.match(
      html,
      /<main\b(?=[^>]*\bid="main-content")(?=[^>]*\btabindex="-1")[^>]*>/i,
    );

    const crawlers = await globalThis.fetch(`${base}/robots.txt`, {
      signal: t.signal,
    });
    assert.equal(crawlers.status, 200);
    assert.match(crawlers.headers.get("content-type"), /^text\/plain\b/i);
    assert.deepEqual((await crawlers.text()).trim().split(/\r?\n/), [
      "User-Agent: *",
      "Allow: /",
    ]);
  },
);
