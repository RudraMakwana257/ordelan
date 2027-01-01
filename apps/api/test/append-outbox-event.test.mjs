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

const insertedEvent = { command: "INSERT", rowCount: 1 };

test("outbox requires PostgreSQL to acknowledge exactly one inserted event", async (t) => {
  for (const result of [
    { command: "INSERT", rowCount: 0 },
    { command: "INSERT", rowCount: 2 },
    { command: "INSERT", rowCount: null },
    { command: "UPDATE", rowCount: 1 },
    { rowCount: 1 },
  ]) {
    await t.test(`${result.command} ${result.rowCount}`, async (caseTest) => {
      const query = caseTest.mock.fn(async () => result);
      await assert.rejects(appendOutboxEvent({ query }, fixture), {
        message: "PostgreSQL did not confirm one inserted outbox event",
      });
      assert.equal(query.mock.callCount(), 1);
    });
  }
});

test("outbox serialization preserves finite numbers and explicit nulls", async (t) => {
  const query = t.mock.fn(async () => insertedEvent);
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

test("outbox rejects invalid JSONB strings and keys before SQL", async (t) => {
  const query = t.mock.fn(async () => insertedEvent);
  for (const text of ["null\0byte", "\uD800", "\uDC00"]) {
    for (const nested of [{ note: text }, { [text]: "value" }]) {
      const payload = { ...fixture.payload, data: { values: [nested] } };
      await assert.rejects(
        appendOutboxEvent({ query }, { ...fixture, payload }),
        {
          name: "TypeError",
          message: "Outbox payload contains invalid JSONB text",
        },
      );
    }
  }
  assert.equal(query.mock.callCount(), 0);
});

test("outbox preserves valid Unicode and literal escape sequences", async (t) => {
  const query = t.mock.fn(async () => insertedEvent);
  const data = { label: "ગુજરાતી 🛠", example: "\\u0000" };
  const payload = { ...fixture.payload, data };
  await appendOutboxEvent({ query }, { ...fixture, payload });
  assert.deepEqual(JSON.parse(query.mock.calls[0].arguments[1][3]), payload);
});

test("outbox rejects invalid payload versions before SQL", async (t) => {
  const query = t.mock.fn(async () => insertedEvent);
  for (const version of [undefined, null, "1", 0, -1, 1.5, NaN, Infinity]) {
    await assert.rejects(
      appendOutboxEvent(
        { query },
        { ...fixture, payload: { ...fixture.payload, version } },
      ),
      {
        name: "RangeError",
        message: "Outbox payload version must be a positive integer",
      },
    );
  }
  await appendOutboxEvent(
    { query },
    { ...fixture, payload: { ...fixture.payload, version: 2 } },
  );
  assert.equal(query.mock.callCount(), 1);
  assert.equal(JSON.parse(query.mock.calls[0].arguments[1][3]).version, 2);
});

test("outbox rejects blank or non-string event types before SQL", async (t) => {
  const query = t.mock.fn(async () => insertedEvent);
  for (const type of [undefined, null, 0, [], "", "   "]) {
    await assert.rejects(
      appendOutboxEvent(
        { query },
        { ...fixture, payload: { ...fixture.payload, type } },
      ),
      {
        name: "TypeError",
        message: "Outbox payload type must be a nonblank string",
      },
    );
  }
  const type = " fixture.changed ";
  await appendOutboxEvent(
    { query },
    { ...fixture, payload: { ...fixture.payload, type } },
  );
  assert.equal(query.mock.callCount(), 1);
  assert.equal(JSON.parse(query.mock.calls[0].arguments[1][3]).type, type);
});

test("outbox rejects data that would not be stored as a JSON object", async (t) => {
  const query = t.mock.fn(async () => insertedEvent);
  for (const data of [
    undefined,
    null,
    "text",
    12,
    [],
    new Date("2026-01-01T00:00:00Z"),
    { toJSON: () => ["not an object"] },
  ]) {
    await assert.rejects(
      appendOutboxEvent(
        { query },
        { ...fixture, payload: { ...fixture.payload, data } },
      ),
      {
        name: "TypeError",
        message: "Outbox payload data must serialize to a JSON object",
      },
    );
  }
  await appendOutboxEvent(
    { query },
    { ...fixture, payload: { ...fixture.payload, data: {} } },
  );
  assert.equal(query.mock.callCount(), 1);
  assert.deepEqual(JSON.parse(query.mock.calls[0].arguments[1][3]).data, {});
});

test("outbox rejects changed routing metadata after serialization", async (t) => {
  const query = t.mock.fn(async () => insertedEvent);
  for (const changes of [
    { type: "fixture.unrelated" },
    { version: 2 },
    { type: undefined },
    { version: "1" },
  ]) {
    await assert.rejects(
      appendOutboxEvent(
        { query },
        {
          ...fixture,
          payload: {
            ...fixture.payload,
            toJSON: () => ({ ...fixture.payload, ...changes }),
          },
        },
      ),
      {
        name: "TypeError",
        message: "Outbox payload type and version must survive serialization",
      },
    );
  }
  assert.equal(query.mock.callCount(), 0);

  await appendOutboxEvent(
    { query },
    {
      ...fixture,
      payload: {
        ...fixture.payload,
        toJSON: () => ({ ...fixture.payload, data: { optional: null } }),
      },
    },
  );
  const payload = query.mock.calls[0].arguments[1][3];
  assert.deepEqual(JSON.parse(payload), {
    ...fixture.payload,
    data: { optional: null },
  });
});

test("outbox accepts the positive bigint bounds without rounding", async (t) => {
  const query = t.mock.fn(async () => insertedEvent);
  for (const sequence of [1n, 9_223_372_036_854_775_807n]) {
    await appendOutboxEvent({ query }, { ...fixture, sequence });
  }
  assert.deepEqual(
    query.mock.calls.map(({ arguments: [, parameters] }) => parameters[2]),
    ["1", "9223372036854775807"],
  );
});

test("outbox rejects invalid sequences without touching the transaction", async (t) => {
  const query = t.mock.fn(async () => {});
  for (const sequence of [0n, -1n, 9_223_372_036_854_775_808n, 1, "1"]) {
    await assert.rejects(
      appendOutboxEvent({ query }, { ...fixture, sequence }),
      {
        name: "RangeError",
        message: "Outbox sequence must fit a positive PostgreSQL bigint",
      },
    );
  }
  assert.equal(query.mock.callCount(), 0);
});
