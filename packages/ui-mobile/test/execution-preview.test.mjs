import test from "node:test";
import assert from "node:assert/strict";
import {
  executionCopy,
  executionOrder,
  executionStage,
  executionVersions,
  isExecutionStatus,
  partnerAction,
} from "../src/execution-preview.ts";

test("all five draft locales distinguish the six execution states and four Partner commands", () => {
  assert.deepEqual(Object.keys(executionCopy), [
    "en",
    "hi",
    "gu",
    "hi-Latn",
    "gu-Latn",
  ]);
  const statuses = Object.keys(executionVersions);
  assert.deepEqual(Object.values(executionVersions), [2, 3, 4, 5, 6, 7]);
  assert.ok(statuses.every(isExecutionStatus));
  assert.equal(isExecutionStatus("REQUESTED"), false);
  assert.equal(isExecutionStatus("toString"), false);
  assert.deepEqual(statuses.map(partnerAction), [
    "en-route",
    "arrive",
    "start",
    "submit-completion",
    undefined,
    undefined,
  ]);
  for (const copy of Object.values(executionCopy)) {
    assert.deepEqual(Object.keys(copy.states), statuses);
    assert.equal(new Set(Object.values(copy.states)).size, statuses.length);
    assert.ok(Object.values(copy.states).every((label) => label.length > 0));
    assert.deepEqual(Object.keys(copy.actions), [
      "en-route",
      "arrive",
      "start",
      "submit-completion",
    ]);
    assert.ok(
      copy.confirm && copy.refresh && copy.testOnly && copy.lastVerifiedStatus,
    );
  }
});

test("the verified lifecycle has six ordinal stages in every draft locale", () => {
  const labels = {
    en: "Step 6 of 6",
    hi: "चरण 6 / 6",
    gu: "પગલું 6 / 6",
    "hi-Latn": "Step 6 / 6",
    "gu-Latn": "Paglu 6 / 6",
  };
  assert.deepEqual(executionOrder, Object.keys(executionVersions));
  for (const locale of Object.keys(executionCopy)) {
    const stages = executionOrder.map((status) =>
      executionStage(status, locale),
    );
    assert.deepEqual(
      stages.map(({ step }) => step),
      [1, 2, 3, 4, 5, 6],
    );
    assert.ok(stages.every(({ total }) => total === 6));
    assert.equal(new Set(stages.map(({ label }) => label)).size, 6);
    assert.equal(stages[5].label, labels[locale]);
  }
});
