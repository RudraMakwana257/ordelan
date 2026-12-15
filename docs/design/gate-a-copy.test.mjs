import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const prototype = readFileSync(
  new URL("./gate-a-phone-walkthrough.html", import.meta.url),
  "utf8",
);
const draft = readFileSync(
  new URL("../localization/gate-a-prototype-copy.md", import.meta.url),
  "utf8",
);
const declarations = /const locales = \[[^]*?\n    const screen =/.exec(
  prototype,
)?.[0];
assert.ok(declarations, "Expected the prototype's inline copy declarations");
// Evaluate data declarations only. The browser navigation and DOM code is not run.
const { locales, fixture, copy, labels } = runInNewContext(
  declarations.replace(/\n    const screen =$/, "") +
    "\n({ locales, fixture, copy, labels });",
  Object.create(null),
  { timeout: 100 },
);

const placeholders = (value) =>
  [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

test("prototype copy has all five locales and consistent fixture placeholders", () => {
  assert.deepEqual([...locales], ["en", "hi", "gu", "hi-Latn", "gu-Latn"]);
  for (const [key, variants] of Object.entries({ ...copy, ...labels })) {
    assert.equal(variants.length, locales.length, key);
    const expected = placeholders(variants[0]);
    for (const [index, value] of variants.entries()) {
      const description = `${key} (${locales[index]})`;
      assert.equal(typeof value, "string", description);
      assert.ok(value.trim(), description);
      assert.deepEqual(placeholders(value), expected, description);
      for (const name of expected) {
        assert.ok(
          Object.hasOwn(fixture, name),
          `${description}: missing ${name}`,
        );
      }
    }
  }
});

test("the five-column draft and prototype use the same scenario copy", () => {
  const tableRows = draft
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .map((line) =>
      line
        .slice(1, -1)
        .split("|")
        .map((cell) => cell.trim()),
    )
    .filter(
      ([label, ...cells]) =>
        cells.length === locales.length &&
        label !== "Screen or action" &&
        label !== "---",
    );
  const unusedRows = [...tableRows];
  // The same report-row title is used twice; compare complete values, not titles.
  for (const [key, variants] of Object.entries({
    ...copy,
    urgentSafety: labels.urgentSafety,
    emergency: labels.emergency,
    emergencySupport: labels.emergencySupport,
    returnToWalkthrough: labels.returnToWalkthrough,
  })) {
    const row = unusedRows.findIndex(([, ...cells]) =>
      cells.every((cell, index) => cell === variants[index]),
    );
    assert.notEqual(row, -1, `No matching draft row for ${key}`);
    unusedRows.splice(row, 1);
  }
  assert.deepEqual(
    unusedRows.map(([label]) => label),
    [],
  );
});
