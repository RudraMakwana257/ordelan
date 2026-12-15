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

const expectedScenarios = {
  1: {
    fixed: "Fixed repair",
    inspection: "Inspection option",
    inspectionDetails: "Inspection details",
    inspectionScope: "Inspection scope",
    backToCatalogue: "Return from inspection",
    request: "Send request",
    pending: "Pending",
    confirmed: "Confirmed",
    closed: "No confirmation by deadline",
    otherTimes: "Next action",
  },
  2: {
    delayed: "Email code delayed",
    resend: "Resend when available",
    offer: "Eligible offer",
    accept: "Accept action",
    expired: "Offer expired",
    accepted: "Accepted",
    jobDetails: "Job details",
    sampleAddress: "Sample address",
    backToAcceptedJob: "Return from job details",
  },
  3: {
    extra: "Proposed extra",
    approve: "Approval action when time is available",
    conflict: "Conflict",
    askSupport: "Next action on conflict",
  },
  4: {
    completed: "Completed, payment pending",
    checkPayment: "Pending action",
    verified: "Verified payment recorded",
    viewPayment: "Verified action",
  },
  5: {
    noShow: "Report reason: no-show",
    incomplete: "Report reason: incomplete work",
    missingReportReason: "Required reason",
    sendReport: "Send action",
    offline: "Offline attempt",
    received: "Confirmed receipt",
  },
  safety: {
    urgentSafety: "Entry and heading",
    emergency: "Immediate danger",
    emergencySupport: "Incident follow-up",
    returnToWalkthrough: "Return action",
  },
};

test("the five-column draft and prototype use the same scenario copy", () => {
  const rows = new Map();
  let section;
  for (const line of draft.split("\n")) {
    if (line.startsWith("## ")) {
      section = /^## (\d+)\./.exec(line)?.[1];
      if (line.startsWith("## Urgent safety exercise")) section = "safety";
    }
    if (!section || !line.startsWith("|")) continue;
    const [label, ...cells] = line
      .slice(1, -1)
      .split("|")
      .map((cell) => cell.trim());
    if (label === "Screen or action" || /^:?-{3,}:?$/.test(label)) continue;
    const id = `${section}: ${label}`;
    assert.equal(cells.length, locales.length, id);
    assert.ok(!rows.has(id), `Duplicate draft row: ${id}`);
    rows.set(id, cells);
  }

  const expectedKeys = Object.values(expectedScenarios).flatMap(Object.keys);
  const variants = {
    ...copy,
    urgentSafety: labels.urgentSafety,
    emergency: labels.emergency,
    emergencySupport: labels.emergencySupport,
    returnToWalkthrough: labels.returnToWalkthrough,
  };
  assert.deepEqual(Object.keys(variants).sort(), expectedKeys.sort());
  for (const [section, scenarios] of Object.entries(expectedScenarios)) {
    for (const [key, label] of Object.entries(scenarios)) {
      const id = `${section}: ${label}`;
      assert.ok(rows.has(id), `Missing draft row: ${id}`);
      assert.deepEqual(rows.get(id), [...variants[key]], `${id} (${key})`);
      rows.delete(id);
    }
  }
  assert.deepEqual([...rows.keys()], []);
});
