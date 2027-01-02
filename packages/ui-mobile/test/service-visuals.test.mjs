import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { URL } from "node:url";
import { catalogueMessages, languages } from "../src/catalogue-copy.ts";

test("all five service discovery locales include descriptive and navigational labels", () => {
  assert.equal(languages.length, 5);
  for (const { id } of languages) {
    const copy = catalogueMessages[id];
    for (const key of [
      "heading",
      "browsePrompt",
      "servicesLabel",
      "servicesTab",
      "serviceDetailsTab",
    ]) {
      assert.ok(copy[key].trim().length > 0, `${id} ${key}`);
    }
    assert.notEqual(copy.servicesTab, copy.serviceDetailsTab, id);
  }
});

test("the original visual icon assets preserve the 3x native raster dimensions", () => {
  const names = [
    "brand",
    "tools",
    "clock",
    "calendar",
    "receipt",
    "status",
    "pending",
    "globe",
    "arrow",
    "back",
    "info",
    "rupee",
  ];
  for (const name of names) {
    const svg = readFileSync(
      new URL(`../assets/icons/${name}.svg`, import.meta.url),
      "utf8",
    );
    assert.match(svg, /viewBox="0 0 32 32"/);
    const png = readFileSync(
      new URL(`../assets/icons/${name}.png`, import.meta.url),
    );
    assert.equal(png.subarray(1, 4).toString("ascii"), "PNG");
    assert.equal(png.readUInt32BE(16), 96);
    assert.equal(png.readUInt32BE(20), 96);
  }
});
