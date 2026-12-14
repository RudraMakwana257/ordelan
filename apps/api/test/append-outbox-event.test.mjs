import assert from "node:assert/strict";
import test from "node:test";
import { appendOutboxEvent } from "../dist/outbox/append-event.js";

const fixture = {
  eventId: "00000000-0000-4000-8000-000000000001",
  aggregateId: "00000000-0000-4000-8000-000000000002",
  sequence: 9_007_199_254_740_993n,
  payload: {
    type: "fixture.changed",
    version: 1,
    data: { values: [0, 0.5, { adjustment: -2, optional: null }] },
  },
};

test("outbox serialization preserves finite numbers and explicit nulls", async (t) => {
  const query = t.mock.fn(async () => {});
  await appendOutboxEvent({ query }, fixture);

  assert.equal(query.mock.callCount(), 1);
  const [, parameters] = query.mock.calls[0].arguments;
  const [eventId, aggregateId, sequence, payload] = parameters;
  assert.deepEqual(
    [eventId, aggregateId, sequence],
    [fixture.eventId, fixture.aggregateId, "9007199254740993"],
  );
  assert.deepEqual(JSON.parse(payload), fixture.payload);
});

test("outbox serialization rejects nested non-finite numbers before SQL", async (t) => {
  const query = t.mock.fn(async () => {});
  for (const value of [NaN, Infinity, -Infinity]) {
    await assert.rejects(
      appendOutboxEvent(
        { query },
        {
          ...fixture,
          payload: {
            ...fixture.payload,
            data: { values: [{ adjustment: value }] },
          },
        },
      ),
      { name: "TypeError", message: "Outbox payload numbers must be finite" },
    );
  }
  assert.equal(query.mock.callCount(), 0);
});
