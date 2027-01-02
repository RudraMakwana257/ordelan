import assert from "node:assert/strict";
import test from "node:test";
import {
  createStagingBookingClient,
  StagingBookingReadUnavailable,
  StagingBookingRejected,
} from "../app/staging-booking-client.ts";

const serviceId = "10000000-0000-4000-8000-000000000001";
const slotId = "20000000-0000-4000-8000-000000000001";
const quoteId = "30000000-0000-4000-8000-000000000001";
const bookingId = "40000000-0000-4000-8000-0000000000ab";
const token = "signed.test.session";
const origin = "https://localhost:55435";
const visit = {
  serviceId,
  version: 1,
  startAt: "2030-01-02T04:30:00Z",
  endAt: "2030-01-02T05:00:00Z",
  pricePaise: "60000",
  currency: "INR",
};
const quote = { ...visit, id: quoteId, expiresAt: "2030-01-02T02:05:00Z" };
const booking = {
  ...visit,
  id: bookingId,
  status: "REQUESTED",
  confirmationDeadline: "2030-01-02T03:30:00Z",
};

function mockClient(...replies) {
  const calls = [];
  const client = createStagingBookingClient({
    origin,
    getAccessToken: async () => token,
    async fetchRequest(url, init) {
      calls.push({ url, ...init });
      const next = replies.shift();
      if (next instanceof Error) throw next;
      assert.ok(next);
      return globalThis.Response.json(next.body, { status: next.status });
    },
  });
  return { client, calls };
}

function pendingClient(status, response, executionEnabled = false) {
  const session = Promise.withResolvers();
  const calls = [];
  const client = createStagingBookingClient({
    origin,
    executionEnabled,
    getAccessToken: () => session.promise,
    async fetchRequest(url, init) {
      calls.push({ url, body: JSON.parse(init.body) });
      return globalThis.Response.json(response, { status });
    },
  });
  return { client, calls, releaseSession: () => session.resolve(token) };
}

test("quote serialization and validation use the original input while the session is pending", async () => {
  const { client, calls, releaseSession } = pendingClient(201, quote);
  const input = { serviceId, slotId };
  const pending = client.quote(input);
  input.serviceId = quoteId;
  input.slotId = bookingId;
  releaseSession();

  assert.deepEqual(await pending, quote);
  assert.deepEqual(calls, [
    { url: origin + "/v1/quotes", body: { serviceId, slotId } },
  ]);
});

test("a booking POST preserves its quote and version while the session is pending", async () => {
  const { client, calls, releaseSession } = pendingClient(201, booking);
  const input = { quoteId, quoteVersion: 1 };
  const pending = client.send(input, "original-key");
  input.quoteId = slotId;
  input.quoteVersion = 2;
  releaseSession();

  assert.deepEqual(await pending, booking);
  assert.deepEqual(calls, [
    { url: origin + "/v1/bookings", body: { quoteId, quoteVersion: 1 } },
  ]);
});

test("completion validates its receipt against the originally submitted booking", async () => {
  const { client, calls, releaseSession } = pendingClient(
    200,
    { bookingId, status: "COMPLETED", version: 7 },
    true,
  );
  const input = { ...booking, status: "AWAITING_CONFIRMATION", version: 6 };
  const pending = client.confirmCompletion(input);
  input.id = quoteId;
  releaseSession();

  await pending;
  assert.deepEqual(calls, [
    {
      url: origin + "/v1/bookings/" + bookingId + "/confirm-completion",
      body: { bookingVersion: 6 },
    },
  ]);
});

test("quote, same-key retry and reopen use the isolated routes and authoritative projection", async () => {
  const lost = new Error("Response timeout");
  const { client, calls } = mockClient(
    { status: 201, body: quote },
    lost,
    { status: 201, body: booking },
    { status: 200, body: booking },
  );
  assert.deepEqual(await client.quote({ serviceId, slotId }), quote);
  const input = { quoteId, quoteVersion: 1 };
  await assert.rejects(client.send(input, "stable-key"), lost);
  assert.deepEqual(await client.send(input, "stable-key"), booking);
  assert.deepEqual(await client.read(bookingId.toUpperCase()), booking);
  assert.deepEqual(
    calls.map(({ url }) => url),
    [
      origin + "/v1/quotes",
      origin + "/v1/bookings",
      origin + "/v1/bookings",
      origin + "/v1/bookings/" + bookingId,
    ],
  );
  assert.ok(
    calls.every(
      ({ headers, redirect, credentials }) =>
        headers.Authorization === "Bearer " + token &&
        redirect === "error" &&
        credentials === "omit",
    ),
  );
  assert.equal(calls[1].headers["Idempotency-Key"], "stable-key");
  assert.deepEqual(calls[1].headers, calls[2].headers);
  assert.equal(calls[1].body, calls[2].body);
});

test("fails closed on untrusted origins, missing sessions, and invalid responses", async () => {
  const params = {
    getAccessToken: async () => null,
    fetchRequest: async () => assert.fail("Must not contact the network"),
  };
  for (const invalid of [
    "http://localhost:40",
    "https://unrelated.invalid",
    "https://localhost/path",
    "https://name:secret@localhost",
  ]) {
    assert.throws(
      () => createStagingBookingClient({ ...params, origin: invalid }),
      /local HTTPS/,
    );
  }
  await assert.rejects(
    createStagingBookingClient({ ...params, origin }).quote({
      serviceId,
      slotId,
    }),
    /session/,
  );
  const { client } = mockClient(
    { status: 201, body: { ...booking, status: "ASSIGNED" } },
    { status: 200, body: { ...booking, id: quoteId } },
    { status: 201, body: { ...quote, pricePaise: "9999999999999999999" } },
  );
  await assert.rejects(
    client.send({ quoteId, quoteVersion: 1 }, "same"),
    /Invalid requested booking/,
  );
  await assert.rejects(client.read(bookingId), /did not match/);
  await assert.rejects(
    client.quote({ serviceId, slotId }),
    /Invalid test booking response/,
  );
});

test("an authorized capacity decision can stop retrying, unlike an ambiguous failure", async () => {
  const { client } = mockClient(
    {
      status: 409,
      body: {
        error: {
          code: "ADMISSION_FULL",
          message: "Admission unavailable",
          requestId: "one",
        },
      },
    },
    {
      status: 503,
      body: {
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Service unavailable",
          requestId: "three",
        },
      },
    },
    {
      status: 409,
      body: {
        error: { code: "ADMISSION_FULL", message: "Admission unavailable" },
      },
    },
    {
      status: 409,
      body: { error: { code: "QUOTE_STALE", message: "", requestId: "four" } },
    },
  );
  const input = { quoteId, quoteVersion: 1 };
  await assert.rejects(client.send(input, "key"), {
    name: "Error",
    reason: "ADMISSION_FULL",
  });
  for (let i = 0; i < 3; i += 1) {
    await assert.rejects(
      client.send(input, "key"),
      (error) => !(error instanceof StagingBookingRejected),
    );
  }
});

for (const field of ["requestId", "message"]) {
  test(`a whitespace-only rejection ${field} leaves the request retryable`, async () => {
    const { client, calls } = mockClient(
      {
        status: 409,
        body: {
          error: {
            code: "ADMISSION_FULL",
            message: "Admission unavailable",
            requestId: "synthetic-request",
            [field]: " \t\n",
          },
        },
      },
      { status: 201, body: booking },
    );
    const input = { quoteId, quoteVersion: 1 };
    await assert.rejects(client.send(input, "original-key"), (error) => {
      return !(error instanceof StagingBookingRejected);
    });
    assert.deepEqual(await client.send(input, "original-key"), booking);
    assert.deepEqual(
      calls.map((call) => [call.headers["Idempotency-Key"], call.body]),
      [
        ["original-key", JSON.stringify(input)],
        ["original-key", JSON.stringify(input)],
      ],
    );
  });
}

test("only an interrupted or temporarily unavailable status read allows showing a stale request", async () => {
  const { client } = mockClient(
    new Error("Network disconnected"),
    ...[500, 502, 503, 504].map((status) => ({ status, body: {} })),
    { status: 401, body: {} },
    { status: 403, body: {} },
    { status: 404, body: {} },
    { status: 200, body: { ...booking, id: quoteId } },
  );
  for (let i = 0; i < 5; i += 1) {
    await assert.rejects(client.read(bookingId), StagingBookingReadUnavailable);
  }
  for (let i = 0; i < 4; i += 1) {
    await assert.rejects(
      client.read(bookingId),
      (error) => !(error instanceof StagingBookingReadUnavailable),
    );
  }
});

test("interrupted status bodies keep the snapshot, but malformed JSON does not", async () => {
  const dropped = new globalThis.Response(
    new globalThis.ReadableStream({
      start(controller) {
        controller.error(new Error("Disconnected while reading status"));
      },
    }),
  );
  const replies = [
    dropped,
    new globalThis.Response("{broken"),
    globalThis.Response.json(booking),
  ];
  const client = createStagingBookingClient({
    origin,
    getAccessToken: async () => token,
    fetchRequest: async () => {
      const response = replies.shift();
      assert.ok(response);
      return response;
    },
  });
  await assert.rejects(client.read(bookingId), StagingBookingReadUnavailable);
  await assert.rejects(client.read(bookingId), SyntaxError);
  assert.deepEqual(await client.read(bookingId), booking);
});

test("immediate status transport errors also keep the last verified snapshot", async (t) => {
  const transportError = new Error("Synthetic status transport failure");
  const disconnected = () => {
    throw transportError;
  };
  for (const [phase, fail] of [
    ["request", disconnected],
    ["body read", async () => ({ status: 200, text: disconnected })],
  ]) {
    await t.test(phase, async () => {
      const replies = [fail, async () => globalThis.Response.json(booking)];
      const client = createStagingBookingClient({
        origin,
        getAccessToken: async () => token,
        fetchRequest: () => replies.shift()(),
      });
      await assert.rejects(
        client.read(bookingId),
        (error) =>
          error instanceof StagingBookingReadUnavailable &&
          error.cause === transportError,
      );
      assert.deepEqual(await client.read(bookingId), booking);
    });
  }
});

test("only the same-ID current status read can return the exact assigned version", async () => {
  const assigned = { ...booking, status: "ASSIGNED", version: 2 };
  const { client } = mockClient(
    { status: 201, body: assigned },
    { status: 200, body: { ...assigned, version: 1 } },
    { status: 200, body: { ...assigned, id: quoteId } },
    { status: 200, body: assigned },
  );
  await assert.rejects(
    client.send({ quoteId, quoteVersion: 1 }, "same"),
    /Invalid requested booking/,
  );
  await assert.rejects(client.read(bookingId), /Invalid test booking status/);
  await assert.rejects(client.read(bookingId), /did not match/);
  assert.deepEqual(await client.read(bookingId), assigned);
});

test("rejects calendar rollovers in quote, receipt, and status timestamps", async (t) => {
  const marchVisit = {
    startAt: "2030-03-02T04:30:00Z",
    endAt: "2030-03-02T05:00:00Z",
  };
  const marchQuote = {
    ...quote,
    ...marchVisit,
    expiresAt: "2030-03-02T02:05:00Z",
  };
  const invalidQuoteTimes = {
    startAt: "2030-02-30T04:30:00Z",
    endAt: "2030-02-30T05:00:00Z",
    expiresAt: "2030-02-30T02:05:00Z",
  };
  for (const [field, timestamp] of Object.entries(invalidQuoteTimes)) {
    await t.test(`quote ${field}`, async () => {
      const { client } = mockClient({
        status: 201,
        body: { ...marchQuote, [field]: timestamp },
      });
      await assert.rejects(client.quote({ serviceId, slotId }), /Invalid test/);
    });
  }

  await t.test("receipt deadline at hour 24", async () => {
    const { client } = mockClient({
      status: 201,
      body: {
        ...booking,
        ...marchVisit,
        confirmationDeadline: "2030-03-01T24:00:00Z",
      },
    });
    await assert.rejects(
      client.send({ quoteId, quoteVersion: 1 }, "stable-key"),
      /Invalid test booking status/,
    );
  });

  await t.test(
    "assigned status with invalid confirmation deadline",
    async () => {
      const { client } = mockClient({
        status: 200,
        body: {
          ...booking,
          ...marchVisit,
          status: "ASSIGNED",
          version: 2,
          confirmationDeadline: "2030-02-30T03:30:00Z",
        },
      });
      await assert.rejects(
        client.read(bookingId),
        /Invalid test booking status/,
      );
    },
  );
});

test("preserves strict timestamp order within one millisecond on leap day", async () => {
  const leapDay = {
    ...quote,
    startAt: "2032-02-29T04:30:00.0002Z",
    endAt: "2032-02-29T04:30:00.0003Z",
    expiresAt: "2032-02-29T04:30:00.0001Z",
  };
  const leapReceipt = {
    ...booking,
    startAt: leapDay.startAt,
    endAt: leapDay.endAt,
    confirmationDeadline: leapDay.expiresAt,
  };
  const equalStart = "2032-02-29T04:30:00.000200Z";
  const { client } = mockClient(
    { status: 201, body: leapDay },
    { status: 200, body: leapReceipt },
    { status: 201, body: { ...leapDay, expiresAt: equalStart } },
    { status: 200, body: { ...leapReceipt, confirmationDeadline: equalStart } },
    { status: 201, body: { ...leapDay, endAt: equalStart } },
  );
  assert.deepEqual(await client.quote({ serviceId, slotId }), leapDay);
  assert.deepEqual(await client.read(bookingId), leapReceipt);
  await assert.rejects(
    client.quote({ serviceId, slotId }),
    /Invalid test quote/,
  );
  await assert.rejects(client.read(bookingId), /Invalid test booking status/);
  await assert.rejects(
    client.quote({ serviceId, slotId }),
    /Invalid test booking response/,
  );
});

test("a session lookup that finishes after the deadline never starts a request", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const session = Promise.withResolvers();
  let fetches = 0;
  const client = createStagingBookingClient({
    origin,
    getAccessToken: () => session.promise,
    async fetchRequest() {
      fetches += 1;
      return globalThis.Response.json(booking, { status: 200 });
    },
  });

  const timedOut = assert.rejects(client.read(bookingId), /timed out/);
  t.mock.timers.tick(12_000);
  await timedOut;
  session.resolve(token);
  await session.promise;
  assert.equal(fetches, 0);
});

test("a stalled send body times out ambiguously and can be retried with the same key", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const reading = Promise.withResolvers();
  const body = Promise.withResolvers();
  const calls = [];
  const client = createStagingBookingClient({
    origin,
    getAccessToken: async () => token,
    async fetchRequest(url, init) {
      calls.push({ url, ...init });
      if (calls.length === 1) {
        return {
          status: 201,
          json() {
            reading.resolve();
            return body.promise;
          },
        };
      }
      return globalThis.Response.json(booking, { status: 201 });
    },
  });

  const input = { quoteId, quoteVersion: 1 };
  const timedOut = assert.rejects(
    client.send(input, "stable-key"),
    (error) =>
      /timed out/.test(error.message) &&
      !(error instanceof StagingBookingRejected),
  );
  await reading.promise;
  t.mock.timers.tick(12_000);
  await timedOut;
  assert.equal(calls[0].signal.aborted, true);
  assert.deepEqual(await client.send(input, "stable-key"), booking);
  assert.equal(calls[1].headers["Idempotency-Key"], "stable-key");
  assert.deepEqual(calls[1].headers, calls[0].headers);
  assert.equal(calls[1].body, calls[0].body);
  body.resolve(booking);
  t.mock.timers.tick(12_000);
  assert.equal(calls[1].signal.aborted, false);
});

test("execution status is opt-in and confirmation retries use the same booking version and key", async () => {
  const pending = { ...booking, version: 6, status: "AWAITING_CONFIRMATION" };
  const completed = { ...booking, version: 7, status: "COMPLETED" };
  const wrongStatus = { ...pending, version: 5 };
  const requests = [];
  const replies = [
    wrongStatus,
    pending,
    new Error("lost response"),
    { bookingId, version: 7, status: "COMPLETED" },
    completed,
  ];
  const client = createStagingBookingClient({
    origin,
    executionEnabled: true,
    getAccessToken: async () => token,
    async fetchRequest(url, init) {
      requests.push({ url, ...init });
      const body = replies.shift();
      if (body instanceof Error) throw body;
      return globalThis.Response.json(body);
    },
  });
  await assert.rejects(client.read(bookingId), /Invalid test booking status/);
  assert.deepEqual(await client.read(bookingId), pending);
  await assert.rejects(
    client.confirmCompletion({ ...pending, status: "IN_PROGRESS" }),
    /Invalid test completion intent/,
  );
  await assert.rejects(client.confirmCompletion(pending), /lost response/);
  await client.confirmCompletion(pending);
  assert.equal(
    requests[2].headers["Idempotency-Key"],
    requests[3].headers["Idempotency-Key"],
  );
  assert.equal(
    requests[2].url,
    `${origin}/v1/bookings/${bookingId}/confirm-completion`,
  );
  assert.deepEqual(JSON.parse(requests[2].body), { bookingVersion: 6 });
  assert.deepEqual(await client.read(bookingId), completed);
  const legacy = mockClient({ status: 200, body: pending });
  assert.equal(legacy.client.confirmCompletion, undefined);
  await assert.rejects(
    legacy.client.read(bookingId),
    /Invalid test booking status/,
  );
});
