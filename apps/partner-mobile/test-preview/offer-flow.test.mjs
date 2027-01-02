import assert from "node:assert/strict";
import test from "node:test";
import { URL } from "node:url";
import { createOfferClient } from "./offer-client.ts";
import { offerCopy } from "./offer-copy.ts";
import { createOfferFlow } from "./offer-flow.ts";
import { createOneTimeSessionReader } from "./offer-session.ts";

const options = {
  origin: "https://127.0.0.1:18443",
  bearer: "signed.test.fixture",
  serviceId: "10000000-0000-4000-8000-000000000001",
};
const offer = {
  id: "21000000-0000-4000-8000-000000000001",
  bookingId: "32000000-0000-4000-8000-000000000001",
  serviceId: options.serviceId,
  version: 1,
  status: "OPEN",
  expiresAt: "2030-01-02T03:30:00Z",
  startAt: "2030-01-02T04:30:00Z",
  endAt: "2030-01-02T05:00:00Z",
};
const receipt = {
  id: offer.id,
  bookingId: offer.bookingId,
  version: 2,
  status: "ACCEPTED",
  acceptedAt: "2030-01-02T03:10:00Z",
};
const error = (code, status) =>
  globalThis.Response.json({ error: { code } }, { status });
const key = "test-acceptance-generation";

test("only explicit same-key retry resolves a lost response and an incomplete conflict", async () => {
  let acceptCalls = 0;
  const states = [];
  const history = [];
  let resume;
  const first = new Promise((_, reject) => {
    resume = reject;
  });
  const api = createOfferClient(options, async (url, init) => {
    history.push({ url, init });
    if (init.method === "GET")
      return globalThis.Response.json({ offers: [offer] });
    acceptCalls++;
    if (acceptCalls === 1) return first;
    if (acceptCalls === 2) return error("OFFER_CONFLICT", 409);
    return globalThis.Response.json(receipt);
  });
  const flow = createOfferFlow(api, key, (state) => states.push(state));
  await flow.refresh();
  assert.equal(states.at(-1).kind, "open");
  const sending = flow.submit(states.at(-1));
  await flow.submit(states.at(-1)); // Synchronous lock prevents a double submit.
  assert.equal(acceptCalls, 1);
  resume(new Error("Lost response"));
  await sending;
  assert.equal(states.at(-1).kind, "uncertain");
  await flow.refresh();
  assert.equal(
    history.length,
    2,
    "An empty/list refresh cannot replace ambiguity",
  );
  await flow.submit(states.at(-1));
  assert.equal(states.at(-1).kind, "uncertain");
  await flow.refresh();
  assert.equal(
    history.length,
    3,
    "An incomplete conflict cannot reopen the inbox",
  );
  await flow.submit(states.at(-1));
  assert.deepEqual(states.at(-1), { kind: "accepted", offer, receipt });
  assert.equal(history.length, 4);
  const [firstWrite, ...retries] = history.slice(1);
  assert.equal(
    firstWrite.url,
    options.origin + "/v1/offers/" + offer.id + "/accept",
  );
  assert.deepEqual(JSON.parse(firstWrite.init.body), { offerVersion: 1 });
  for (const retry of retries) {
    assert.equal(retry.url, firstWrite.url);
    assert.equal(retry.init.body, firstWrite.init.body);
    assert.equal(
      retry.init.headers["Idempotency-Key"],
      firstWrite.init.headers["Idempotency-Key"],
    );
  }
  assert.equal(firstWrite.init.credentials, "omit");
  assert.equal(firstWrite.init.redirect, "error");
  assert.equal(
    firstWrite.init.headers.Authorization,
    "Bearer " + options.bearer,
  );
  await flow.submit(states.at(-1));
  assert.equal(acceptCalls, 3);
});

test("empty, denied, invalid and unavailable inboxes never accept", async () => {
  const cases = [
    [globalThis.Response.json({ offers: [] }), "empty"],
    [error("FORBIDDEN", 403), "denied"],
    [error("SERVICE_UNAVAILABLE", 503), "unavailable"],
    [
      globalThis.Response.json({
        offers: [{ ...offer, serviceId: receipt.id }],
      }),
      "unavailable",
    ],
    [globalThis.Response.json({ offers: [offer, offer] }), "unavailable"],
  ];
  for (const [response, expected] of cases) {
    const states = [];
    let calls = 0;
    const flow = createOfferFlow(
      createOfferClient(options, async () => {
        ++calls;
        return response;
      }),
      key,
      (state) => states.push(state),
    );
    await flow.refresh();
    await flow.submit(states.at(-1));
    assert.deepEqual(
      states.map((state) => state.kind),
      ["loading", expected],
    );
    assert.equal(calls, 1);
  }
});

test("a mismatched receipt stays uncertain; a definitive offer conflict is not acceptance", async () => {
  const responses = [
    globalThis.Response.json({ offers: [offer] }),
    globalThis.Response.json({ ...receipt, bookingId: offer.id }),
    globalThis.Response.json(
      {
        error: {
          code: "OFFER_CONFLICT",
          message: "The offer is no longer open",
          requestId: "synthetic-request",
        },
      },
      { status: 409 },
    ),
  ];
  const states = [];
  const api = createOfferClient(options, async () => responses.shift());
  const flow = createOfferFlow(api, key, (state) => states.push(state));
  await flow.refresh();
  await flow.submit(states.at(-1));
  await flow.submit(states.at(-1));
  assert.deepEqual(
    states.map((state) => state.kind),
    ["loading", "open", "sending", "uncertain", "sending", "closed"],
  );
});

test("stock entry cannot reach the preview and the preview rejects external origins", async () => {
  const { readFile } = await import("node:fs/promises");
  const manifest = JSON.parse(
    await readFile(new URL("../package.json", import.meta.url)),
  );
  const source = await readFile(
    new URL("../app/index.tsx", import.meta.url),
    "utf8",
  );
  assert.equal(manifest.main, "app/index.tsx");
  assert.doesNotMatch(source, /test-preview|offer-screen/);
  for (const origin of [
    "http://127.0.0.1:18443",
    "https://example.com",
    "https://127.0.0.1:18443/other",
    "https://user@127.0.0.1:18443",
  ]) {
    assert.throws(
      () =>
        createOfferClient({ ...options, origin }, () => {
          assert.fail("Invalid fixture must not issue any HTTP request");
        }),
      /disposable Partner session/,
    );
  }
});

test("invalid calendar timestamps cannot open a test offer", async () => {
  const marchOffer = {
    ...offer,
    expiresAt: "2030-03-03T03:30:00Z",
    startAt: "2030-03-03T04:30:00Z",
    endAt: "2030-03-05T05:00:00Z",
  };
  for (const [field, malformed] of [
    ["expiresAt", "2030-02-30T03:30:00Z"],
    ["startAt", "2030-03-03T24:00:00Z"],
    ["endAt", "2030-03-03T24:00:00Z"],
  ]) {
    const client = createOfferClient(options, async () =>
      globalThis.Response.json({
        offers: [{ ...marchOffer, [field]: malformed }],
      }),
    );
    await assert.rejects(client.list(), /Invalid synthetic test offer/, field);
  }
});

test("the inbox preserves a visit interval within one millisecond", async () => {
  const shortVisit = {
    ...offer,
    expiresAt: "2030-01-02T04:30:00.0001Z",
    startAt: "2030-01-02T04:30:00.0002Z",
    endAt: "2030-01-02T04:30:00.0003Z",
  };
  const list = (row) =>
    createOfferClient(options, async () =>
      globalThis.Response.json({ offers: [row] }),
    ).list();
  assert.deepEqual(await list(shortVisit), shortVisit);
  const cutoffAtStart = {
    ...shortVisit,
    expiresAt: "2030-01-02T04:30:00.000200Z",
  };
  assert.deepEqual(await list(cutoffAtStart), cutoffAtStart);
  await assert.rejects(
    list({ ...shortVisit, endAt: "2030-01-02T04:30:00.000200Z" }),
    /Invalid synthetic test offer/,
  );
  await assert.rejects(
    list({ ...shortVisit, endAt: "2030-01-02T04:30:00.0001Z" }),
    /Invalid synthetic test offer/,
  );
});

test("the inbox rejects a cutoff after the visit starts within one millisecond", async () => {
  const client = createOfferClient(options, async () =>
    globalThis.Response.json({
      offers: [
        {
          ...offer,
          expiresAt: "2030-01-02T04:30:00.0002Z",
          startAt: "2030-01-02T04:30:00.0001Z",
        },
      ],
    }),
  );
  await assert.rejects(client.list(), /Invalid synthetic test offer/);
});

test("an invalid acceptance time stays uncertain; a valid leap-day retry can confirm", async () => {
  const leapOffer = {
    ...offer,
    expiresAt: "2032-02-29T03:30:00Z",
    startAt: "2032-02-29T04:30:00Z",
    endAt: "2032-02-29T05:00:00Z",
  };
  const valid = { ...receipt, acceptedAt: "2032-02-29T03:10:00.123456Z" };
  let writes = 0;
  const client = createOfferClient(options, async (_url, init) =>
    globalThis.Response.json(
      init.method === "GET"
        ? { offers: [leapOffer] }
        : ++writes === 1
          ? { ...receipt, acceptedAt: "2030-02-29T03:10:00Z" }
          : valid,
    ),
  );
  const states = [];
  const flow = createOfferFlow(client, key, (state) => states.push(state));
  await flow.refresh();
  await flow.submit(states.at(-1));
  assert.equal(states.at(-1).kind, "uncertain");
  assert.equal(writes, 1);
  await flow.submit(states.at(-1));
  assert.deepEqual(states.at(-1), {
    kind: "accepted",
    offer: leapOffer,
    receipt: valid,
  });
  assert.equal(writes, 2);
});

test("only a receipt strictly before the offer cutoff can confirm", async () => {
  const expiring = { ...offer, expiresAt: "2030-01-02T03:30:00.000200Z" };
  const valid = { ...receipt, acceptedAt: "2030-01-02T03:30:00.0001Z" };
  const replies = [
    { ...receipt, acceptedAt: "2030-01-02T03:30:00.0002Z" },
    { ...receipt, acceptedAt: "2030-01-02T03:30:00.000201Z" },
    valid,
  ];
  const writes = [];
  const client = createOfferClient(options, async (_url, init) => {
    if (init.method === "GET")
      return globalThis.Response.json({ offers: [expiring] });
    writes.push(init.headers["Idempotency-Key"]);
    return globalThis.Response.json(replies.shift());
  });
  const states = [];
  const flow = createOfferFlow(client, key, (state) => states.push(state));
  await flow.refresh();
  for (const label of ["at cutoff", "after cutoff"]) {
    await flow.submit(states.at(-1));
    assert.equal(states.at(-1).kind, "uncertain", label);
  }
  await flow.submit(states.at(-1));
  assert.deepEqual(states.at(-1), {
    kind: "accepted",
    offer: expiring,
    receipt: valid,
  });
  assert.equal(writes.length, 3);
  assert.equal(new Set(writes).size, 1);
});

test("consume the fixture before exposure and never reload it across processes", async () => {
  let stored = "synthetic session";
  let consumes = 0;
  let releaseRemoval;
  const removal = new Promise((resolve) => {
    releaseRemoval = resolve;
  });
  const reader = () =>
    createOneTimeSessionReader(
      async () => stored,
      async () => {
        consumes++;
        await removal;
        stored = null;
      },
    );
  const read = reader();
  const pending = read();
  let exposed = false;
  void pending.then(() => {
    exposed = true;
  });
  assert.equal(read(), pending);
  await Promise.resolve();
  assert.equal(consumes, 1);
  assert.equal(exposed, false);
  releaseRemoval();
  assert.equal(await pending, "synthetic session");
  await assert.rejects(reader()(), /No disposable Partner session/);
  assert.equal(consumes, 1);
});

test("a failed fixture removal never exposes a session", async () => {
  const read = createOneTimeSessionReader(
    async () => "synthetic session",
    async () => {
      throw new Error("fixture removal failed");
    },
  );
  const first = read();
  await assert.rejects(first, /fixture removal failed/);
  assert.equal(read(), first);
});

test("execution commands use the freshly read version, reject status mismatches and retain the retry key", async () => {
  const job = {
    bookingId: offer.bookingId,
    version: 2,
    status: "ASSIGNED",
    serviceId: offer.serviceId,
    startAt: offer.startAt,
    endAt: offer.endAt,
  };
  const requests = [];
  const responses = [
    { jobs: [{ ...job, version: 3 }] },
    { jobs: [job] },
    new Error("lost response"),
    { bookingId: job.bookingId, version: 3, status: "EN_ROUTE" },
    { jobs: [{ ...job, version: 3, status: "EN_ROUTE" }] },
  ];
  const client = createOfferClient(options, async (url, init) => {
    requests.push({ url, ...init });
    const body = responses.shift();
    if (body instanceof Error) throw body;
    return globalThis.Response.json(body);
  });
  await assert.rejects(client.listJobs(), /Invalid test visit/);
  assert.deepEqual(await client.listJobs(), job);
  await assert.rejects(
    client.advanceJob({ ...job, version: 6, status: "AWAITING_CONFIRMATION" }),
    /Invalid test execution intent/,
  );
  await assert.rejects(client.advanceJob(job), /lost response/);
  await client.advanceJob(job);
  assert.equal(
    requests[2].headers["Idempotency-Key"],
    requests[3].headers["Idempotency-Key"],
  );
  assert.equal(
    requests[2].url,
    `${options.origin}/v1/bookings/${job.bookingId}/en-route`,
  );
  assert.deepEqual(JSON.parse(requests[2].body), { bookingVersion: 2 });
  assert.equal((await client.listJobs()).status, "EN_ROUTE");
});

for (const field of ["requestId", "message"]) {
  test(`a whitespace-only offer conflict ${field} cannot retire the acceptance intent`, async () => {
    const history = [];
    const states = [];
    let accepts = 0;
    const api = createOfferClient(options, async (url, init) => {
      history.push({ url, init });
      if (init.method === "GET")
        return globalThis.Response.json({ offers: [offer] });
      if (++accepts === 1)
        return globalThis.Response.json(
          {
            error: {
              code: "OFFER_CONFLICT",
              requestId: "synthetic-request",
              message: "The offer is no longer open",
              [field]: " \t\n",
            },
          },
          { status: 409 },
        );
      return globalThis.Response.json(receipt);
    });
    const flow = createOfferFlow(api, key, (state) => states.push(state));
    await flow.refresh();
    await flow.submit(states.at(-1));
    assert.deepEqual(states.at(-1), { kind: "uncertain", offer });
    await flow.refresh();
    assert.equal(history.length, 2, "Ambiguity cannot reopen the inbox");
    await flow.submit(states.at(-1));
    assert.deepEqual(states.at(-1), { kind: "accepted", offer, receipt });
    assert.equal(history.length, 3);
    const [first, retry] = history.slice(1);
    assert.equal(retry.url, first.url);
    assert.equal(retry.init.body, first.init.body);
    assert.equal(
      retry.init.headers["Idempotency-Key"],
      first.init.headers["Idempotency-Key"],
    );
  });
}

test("a delayed Accept tap cannot send after an inbox refresh or replace an explicit retry", async () => {
  const states = [];
  const writes = [];
  const api = createOfferClient(options, async (url, init) => {
    if (init.method === "GET")
      return globalThis.Response.json({ offers: [offer] });
    writes.push({ url, body: init.body, key: init.headers["Idempotency-Key"] });
    if (writes.length === 1) throw new Error("Lost response");
    return globalThis.Response.json(receipt);
  });
  const flow = createOfferFlow(api, key, (state) => states.push(state));
  const displayed = () => states.at(-1);

  await flow.refresh();
  const firstDisplay = displayed();
  await flow.refresh();
  const latestDisplay = displayed();
  assert.deepEqual(latestDisplay, firstDisplay);
  assert.notEqual(latestDisplay, firstDisplay);

  await flow.submit(firstDisplay);
  assert.equal(writes.length, 0, "A tap from the earlier inbox cannot accept");
  await flow.submit(latestDisplay);
  assert.equal(writes.length, 1);
  assert.equal(displayed().kind, "uncertain");

  const retryDisplay = displayed();
  await flow.submit(latestDisplay);
  assert.equal(writes.length, 1, "An old Accept tap cannot authorize Retry");
  await flow.submit(retryDisplay);
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[1], writes[0], "Retry preserves the exact intent");
  assert.equal(displayed().kind, "accepted");
});

test("a denied retry leaves an earlier acceptance uncertain and keeps the original intent", async () => {
  const writes = [];
  const states = [];
  let reads = 0;
  const client = createOfferClient(options, async (_url, init) => {
    if (init.method === "GET") {
      reads++;
      return globalThis.Response.json({ offers: [offer] });
    }
    writes.push({ key: init.headers["Idempotency-Key"], body: init.body });
    if (writes.length === 1) throw new Error("response lost");
    if (writes.length === 2) return error("FORBIDDEN", 403);
    return globalThis.Response.json(receipt);
  });
  const flow = createOfferFlow(client, key, (state) => states.push(state));
  await flow.refresh();
  await flow.submit(states.at(-1));
  await flow.submit(states.at(-1));
  assert.deepEqual(states.at(-1), { kind: "uncertain", offer });
  await flow.refresh();
  assert.equal(reads, 1);
  await flow.submit(states.at(-1));
  assert.deepEqual(states.at(-1), { kind: "accepted", offer, receipt });
  assert.equal(writes.length, 3);
  assert.deepEqual(writes.slice(1), [writes[0], writes[0]]);
});

test("all five uncertain-acceptance messages describe a possible acceptance", () => {
  assert.deepEqual(
    Object.values(offerCopy).map((copy) => copy[2][1]),
    [
      "The test offer may already have been accepted.",
      "हो सकता है कि टेस्ट ऑफ़र पहले ही स्वीकार हो गया हो।",
      "ટેસ્ટ ઑફર કદાચ પહેલેથી સ્વીકારાઈ ગઈ છે.",
      "Ho sakta hai test offer pehle hi accept ho gaya ho.",
      "Test offer kadach pahelathi svikarai gai chhe.",
    ],
  );
});
