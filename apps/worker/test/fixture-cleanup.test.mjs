import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import { applyEffect } from "./fixture.mjs";

test("worker fixture closes the client after connection failure", async (t) => {
  const failure = new Error("synthetic connect failure");
  t.mock.method(pg.Client.prototype, "connect", async () => {
    throw failure;
  });
  const close = t.mock.method(pg.Client.prototype, "end", async () => {});
  await assert.rejects(
    applyEffect({}, "synthetic", "synthetic-event"),
    (error) => {
      assert.equal(error, failure);
      return true;
    },
  );
  assert.equal(close.mock.callCount(), 1);
});

test("worker fixture preserves connection and cleanup failures", async (t) => {
  const failure = new Error("synthetic connect failure");
  const closeFailure = new Error("synthetic close failure");
  t.mock.method(pg.Client.prototype, "connect", async () => {
    throw failure;
  });
  const close = t.mock.method(pg.Client.prototype, "end", async () => {
    throw closeFailure;
  });
  await assert.rejects(
    applyEffect({}, "synthetic", "synthetic-event"),
    (error) => {
      assert.ok(error instanceof AggregateError);
      assert.deepEqual(error.errors, [failure, closeFailure]);
      assert.equal(error.cause, closeFailure);
      return true;
    },
  );
  assert.equal(close.mock.callCount(), 1);
});
