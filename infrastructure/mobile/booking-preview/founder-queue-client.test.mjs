import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createFounderQueueClient,
  FounderOfferUnavailable,
} from "./founder-queue-client.mjs";

const bookingId = "10000000-0000-4000-8000-000000000001";
const partnerId = "20000000-0000-4000-8000-000000000001";
const offerId = "30000000-0000-4000-8000-000000000001";
const fixture = {
  origin: "https://127.0.0.1:12345",
  founder: "synthetic.signed.fixture",
  partnerId,
};
const booking = {
  bookingId,
  bookingVersion: 1,
  confirmationDeadline: "2030-01-01T03:30:00.000Z",
  startAt: "2030-01-01T04:30:00.000Z",
  endAt: "2030-01-01T05:00:00.000Z",
};
const receipt = {
  id: offerId,
  bookingId,
  partnerId,
  status: "OPEN",
  version: 1,
  expiresAt: booking.confirmationDeadline,
};

test("only explicit selection can offer the listed booking, with a stable retry key", async () => {
  const calls = [];
  const client = createFounderQueueClient(fixture, async (url, init) => {
    calls.push([url, init]);
    if (init.method === "GET")
      return globalThis.Response.json({ requests: [booking] });
    return globalThis.Response.json(
      calls.length === 2 ? { ...receipt, bookingId: offerId } : receipt,
      { status: 201 },
    );
  });

  await assert.rejects(client.offer(bookingId), /Select a pending/);
  assert.deepEqual(await client.list(), [booking]);
  assert.equal(calls.length, 1);
  await assert.rejects(client.offer(bookingId), /not verified/);
  assert.deepEqual(await client.offer(bookingId), { offerId, bookingId });
  for (const [url, init] of calls.slice(1)) {
    assert.equal(
      url,
      fixture.origin + "/v1/admin/bookings/" + bookingId + "/offers",
    );
    assert.deepEqual(JSON.parse(init.body), { bookingVersion: 1, partnerId });
  }
  assert.equal(
    calls[1][1].headers["Idempotency-Key"],
    calls[2][1].headers["Idempotency-Key"],
  );
  await assert.rejects(client.offer(bookingId), /Select a pending/);
});

test("an earlier offer receipt does not retire a refreshed booking version", async () => {
  let row = booking;
  const first = Promise.withResolvers();
  const submitted = [];
  const client = createFounderQueueClient(fixture, async (_url, init) => {
    if (init.method === "GET")
      return globalThis.Response.json({ requests: [row] });
    submitted.push([JSON.parse(init.body), init.headers["Idempotency-Key"]]);
    return submitted.length === 1
      ? first.promise
      : globalThis.Response.json(receipt, { status: 201 });
  });

  assert.deepEqual(await client.list(), [booking]);
  const inFlight = client.offer(bookingId);
  row = { ...booking, bookingVersion: 2 };
  assert.deepEqual(await client.list(), [row]);
  first.resolve(globalThis.Response.json(receipt, { status: 201 }));
  assert.deepEqual(await inFlight, { offerId, bookingId });
  assert.deepEqual(await client.offer(bookingId), { offerId, bookingId });
  assert.deepEqual(submitted, [
    [{ bookingVersion: 1, partnerId }, `founder-queue-${bookingId}-1`],
    [{ bookingVersion: 2, partnerId }, `founder-queue-${bookingId}-2`],
  ]);
  await assert.rejects(client.offer(bookingId), /Select a pending/);
});

test("queue rows and restored selections use the dispatch booking version range", async (t) => {
  for (const [bookingVersion, valid] of [
    [1, true],
    [2_147_483_647, true],
    [2_147_483_648, false],
    [0, false],
    [1.5, false],
    ["1", false],
  ]) {
    await t.test(JSON.stringify(bookingVersion), async () => {
      const row = { ...booking, bookingVersion };
      const fetchRequest = t.mock.fn(async (_url, init) => {
        assert.equal(init.method, "GET");
        return globalThis.Response.json({ requests: [row] });
      });
      const client = createFounderQueueClient(fixture, fetchRequest);
      if (valid) {
        assert.deepEqual(await client.list(), [row]);
        assert.deepEqual(client.restoreSelection(row), row);
      } else {
        await assert.rejects(client.list(), /Invalid synthetic booking/);
        assert.throws(
          () => client.restoreSelection(row),
          /Invalid synthetic booking/,
        );
        await assert.rejects(client.offer(bookingId), /Select a pending/);
      }
      assert.equal(fetchRequest.mock.callCount(), 1);
    });
  }
});

test("only a complete expected 409 can retire the offer intent", async (t) => {
  const conflict = {
    code: "BOOKING_CONFLICT",
    message: "The test booking is unavailable",
    requestId: "synthetic-request",
  };
  for (const { name, error, status = 409, definitive = false } of [
    { name: "booking conflict", error: conflict, definitive: true },
    {
      name: "partner unavailable",
      error: { ...conflict, code: "PARTNER_UNAVAILABLE" },
      definitive: true,
    },
    {
      name: "missing request ID",
      error: { ...conflict, requestId: undefined },
    },
    { name: "empty request ID", error: { ...conflict, requestId: "" } },
    {
      name: "whitespace-only request ID",
      error: { ...conflict, requestId: " \t\n" },
    },
    { name: "missing message", error: { ...conflict, message: undefined } },
    { name: "empty message", error: { ...conflict, message: "" } },
    {
      name: "whitespace-only message",
      error: { ...conflict, message: " \t\n" },
    },
    { name: "non-string message", error: { ...conflict, message: [] } },
    { name: "wrong HTTP status", error: conflict, status: 503 },
    {
      name: "unrecognized conflict code",
      error: { ...conflict, code: "IDEMPOTENCY_CONFLICT" },
    },
  ]) {
    await t.test(name, async () => {
      const client = createFounderQueueClient(fixture, async (_url, init) =>
        init.method === "GET"
          ? globalThis.Response.json({ requests: [booking] })
          : globalThis.Response.json({ error }, { status }),
      );
      await client.list();
      await assert.rejects(
        client.offer(bookingId),
        definitive
          ? FounderOfferUnavailable
          : { message: "Synthetic dispatch request was not verified" },
      );
    });
  }
});
