import assert from "node:assert/strict";
import test from "node:test";
import {
  getSafetyTranslation,
  safetyLocales,
  safetyMessages,
} from "../src/safety-text.ts";

const emergencyMessageKeys = ["guidance", "dial", "dialerUnavailable"];
const plainMessageKeys = [
  "title",
  "language",
  "languageSaveUnavailable",
  "back",
];
const testEmergencyNumber = "999001";

function messageArguments(message) {
  return [...message.matchAll(/\{\s*([A-Za-z][\w.]*)\s*(?:,\s*([A-Za-z]+))?/gu)]
    .map(([, name, format]) => `${name}:${format ?? "string"}`)
    .sort();
}

test("all safety locales render their bundled ICU messages", () => {
  assert.deepEqual(
    safetyLocales.map(({ id }) => id),
    ["en", "hi", "gu", "hi-Latn", "gu-Latn"],
  );

  const expectedKeys = Object.keys(safetyMessages.en).sort();
  for (const { id } of safetyLocales) {
    const translate = getSafetyTranslation(id);
    assert.deepEqual(
      Object.keys(safetyMessages[id]).sort(),
      expectedKeys,
      `${id} must have exactly the English safety message keys`,
    );

    for (const key of plainMessageKeys) {
      assert.deepEqual(
        messageArguments(safetyMessages[id][key]),
        [],
        `${id}.${key} must not declare ICU arguments`,
      );
      const rendered = translate(key);
      assert.equal(typeof rendered, "string", `${id}.${key} must be text`);
      assert.notEqual(rendered.trim(), "", `${id}.${key} must not be empty`);
      assert.doesNotMatch(rendered, /[{}]/u, `${id}.${key} has raw ICU syntax`);
    }

    for (const key of emergencyMessageKeys) {
      assert.deepEqual(
        messageArguments(safetyMessages[id][key]),
        ["emergencyNumber:string"],
        `${id}.${key} must declare the named string argument`,
      );
      const rendered = translate(key, {
        emergencyNumber: testEmergencyNumber,
      });
      assert.match(
        rendered,
        new RegExp(`\\b${testEmergencyNumber}\\b`, "u"),
        `${id}.${key} must render the named emergencyNumber argument`,
      );
      assert.doesNotMatch(rendered, /[{}]/u, `${id}.${key} has raw ICU syntax`);
    }
  }
});

test("unsupported safety locales fall back to complete English messages", () => {
  const english = getSafetyTranslation("en");
  const fallback = getSafetyTranslation("unsupported");

  for (const key of plainMessageKeys) {
    assert.equal(fallback(key), english(key));
  }
  for (const key of emergencyMessageKeys) {
    const args = { emergencyNumber: testEmergencyNumber };
    assert.equal(fallback(key, args), english(key, args));
  }
});
