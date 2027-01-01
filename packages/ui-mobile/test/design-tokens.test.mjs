import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { URL } from "node:url";
import {
  ambient,
  color,
  glass,
  motion,
  primaryControl,
  primaryText,
  radius,
  secondaryControl,
  space,
  touchTarget,
  type,
} from "../src/design-tokens.ts";

const css = readFileSync(
  new URL("../src/premium.css", import.meta.url),
  "utf8",
);
const cssToken = (name) =>
  new RegExp(`--${name}:\\s*([^;]+);`).exec(css)?.[1]?.trim();
const kebab = (name) =>
  name.replace(/[A-Z]/g, (char) => "-" + char.toLowerCase());

test("Turbo tracks the shared premium stylesheet for web builds", () => {
  const turbo = JSON.parse(
    readFileSync(new URL("../../../turbo.json", import.meta.url), "utf8"),
  );
  assert.ok(
    turbo.globalDependencies.includes("packages/ui-mobile/src/premium.css"),
    "The shared web stylesheet must be included in the Turbo cache key",
  );
});

function rgb(hex) {
  return hex
    .match(/[a-f0-9]{2}/gi)
    .map((channel) => parseInt(channel, 16) / 255);
}
function luminance(channels) {
  const linear = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}
function ratio(a, b) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
function blend(foreground, background, opacity) {
  return foreground.map(
    (channel, i) => opacity * channel + (1 - opacity) * background[i],
  );
}

test("native and browser tokens use the same four sizes and 8-point spacing", () => {
  assert.deepEqual(Object.values(type), [32, 24, 16, 12]);
  assert.deepEqual(Object.values(space), [4, 8, 16, 24, 32, 40, 48, 64]);
  for (const [prefix, values] of [
    ["type", type],
    ["space", space],
    ["radius", radius],
  ]) {
    for (const [key, value] of Object.entries(values)) {
      assert.equal(cssToken(`${prefix}-${key}`), `${value / 16}rem`);
    }
  }
  for (const [key, value] of Object.entries(color)) {
    assert.equal(cssToken(kebab(key)), value);
  }
  assert.equal(cssToken("touch-target"), `${touchTarget / 16}rem`);
  assert.equal(cssToken("duration"), `${motion.duration}ms`);
  assert.equal(
    cssToken("ambient").replace(/\s+/g, ""),
    ambient.replace(/\s+/g, ""),
  );
  assert.equal(primaryControl.minHeight, 48);
  assert.equal(secondaryControl.minHeight, 48);
  assert.equal(primaryText.fontSize, type.body);
  assert.equal(glass.backgroundColor, color.glass);
});

test("text and pressed primary controls meet 4.5:1 contrast on their surfaces", () => {
  for (const [foreground, background] of [
    [color.ink, color.canvas],
    [color.muted, color.canvas],
    [color.muted, color.glassStrong],
    [color.accent, color.tint],
    [color.onAccent, color.accent],
    [color.onAccent, color.accentDark],
    [color.heroLabel, color.accentDark],
    [color.warning, color.warningSurface],
    [color.success, color.successSurface],
  ]) {
    assert.ok(
      ratio(rgb(foreground), rgb(background)) >= 4.5,
      `${foreground} on ${background}`,
    );
  }
  const darkestGlass = blend([1, 1, 250 / 255], [0, 0, 0], 0.88);
  assert.ok(ratio(rgb(color.muted), darkestGlass) >= 4.5);
  const pressed = blend(
    rgb(color.accent),
    rgb(color.glassStrong),
    motion.pressedOpacity,
  );
  assert.ok(ratio(rgb(color.onAccent), pressed) >= 4.5);
});
