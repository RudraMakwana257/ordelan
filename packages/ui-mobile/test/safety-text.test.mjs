import assert from "node:assert/strict";
import test from "node:test";
import {
  emergencyNumber,
  getSafetyTranslation,
  safetyLocales,
} from "../src/safety-text.ts";

const emergencyMessageKeys = ["guidance", "dial", "dialerUnavailable"];
const plainMessageKeys = [
  "title",
  "language",
  "languageSaveUnavailable",
  "back",
];

test("all safety locales render their bundled ICU messages", () => {
  assert.deepEqual(
    safetyLocales.map(({ id }) => id),
    ["en", "hi", "gu", "hi-Latn", "gu-Latn"],
  );

  for (const { id } of safetyLocales) {
    const translate = getSafetyTranslation(id);

    for (const key of plainMessageKeys) {
      const rendered = translate(key);
      assert.equal(typeof rendered, "string", `${id}.${key} must be text`);
      assert.notEqual(rendered.trim(), "", `${id}.${key} must not be empty`);
      assert.doesNotMatch(rendered, /[{}]/u, `${id}.${key} has raw ICU syntax`);
    }

    for (const key of emergencyMessageKeys) {
      const rendered = translate(key, { emergencyNumber });
      assert.match(
        rendered,
        new RegExp(`\\b${emergencyNumber}\\b`, "u"),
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
    const args = { emergencyNumber };
    assert.equal(fallback(key, args), english(key, args));
  }
});
