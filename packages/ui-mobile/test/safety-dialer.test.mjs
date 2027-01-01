import assert from "node:assert/strict";
import test from "node:test";
import { createSafetyDialer } from "../src/safety-dialer.ts";

test("a failed opening notification leaves the next dialer attempt available", async () => {
  const failure = new Error("Synthetic opening notification failure");
  const states = [];
  let calls = 0;
  const dialer = createSafetyDialer(
    async () => {
      calls++;
    },
    (state) => {
      states.push(state);
      if (states.length === 1) throw failure;
    },
  );

  await assert.rejects(dialer.open(), (error) => error === failure);
  assert.equal(calls, 0);
  await dialer.open();
  assert.equal(calls, 1);
  assert.deepEqual(states, ["opening", "opening", "idle"]);
});

test("an earlier opening failure cannot release a reentrant newer attempt", async () => {
  const failure = new Error("Synthetic opening notification failure");
  const native = Promise.withResolvers();
  const states = [];
  let calls = 0;
  let reopened;
  const dialer = createSafetyDialer(
    () => {
      calls++;
      return calls === 1 ? native.promise : Promise.resolve();
    },
    (state) => {
      states.push(state);
      if (states.length === 1) {
        dialer.reset();
        reopened = dialer.open();
        throw failure;
      }
    },
  );

  await assert.rejects(dialer.open(), (error) => error === failure);
  assert.equal(calls, 1);
  await dialer.open();
  assert.equal(calls, 1);
  assert.deepEqual(states, ["opening", "opening"]);
  native.resolve();
  await reopened;
  assert.deepEqual(states, ["opening", "opening", "idle"]);
});

test("rapid taps request the native dialer once and a failure allows retry", async () => {
  const native = Promise.withResolvers();
  const calls = [];
  const states = [];
  const dialer = createSafetyDialer(
    () => {
      calls.push("open");
      return calls.length === 1 ? native.promise : Promise.resolve();
    },
    (state) => states.push(state),
  );

  const first = dialer.open();
  await dialer.open();
  assert.deepEqual(calls, ["open"]);
  assert.deepEqual(states, ["opening"]);
  native.reject(new Error("Synthetic dialer failure"));
  await first;
  assert.deepEqual(states, ["opening", "unavailable"]);

  await dialer.open();
  assert.deepEqual(calls, ["open", "open"]);
  assert.deepEqual(states, ["opening", "unavailable", "opening", "idle"]);
});

test("a failure after closing cannot change the reopened panel's state", async () => {
  const earlier = Promise.withResolvers();
  const current = Promise.withResolvers();
  const requests = [earlier.promise, current.promise];
  const states = [];
  const dialer = createSafetyDialer(
    () => requests.shift(),
    (state) => states.push(state),
  );

  const closedPanel = dialer.open();
  dialer.reset();
  const reopenedPanel = dialer.open();
  earlier.reject(new Error("Synthetic failure from the closed panel"));
  await closedPanel;
  assert.deepEqual(states, ["opening", "opening"]);

  current.resolve();
  await reopenedPanel;
  assert.deepEqual(states, ["opening", "opening", "idle"]);
});
