import assert from "node:assert/strict";
import test from "node:test";
import { createExecutionFlow } from "./execution-flow.ts";
import { createOfferClient } from "./offer-client.ts";

const options = {
  origin: "https://127.0.0.1:18443",
  bearer: "signed.test.fixture",
  serviceId: "10000000-0000-4000-8000-000000000001",
};
const visit = {
  bookingId: "32000000-0000-4000-8000-000000000001",
  version: 2,
  status: "ASSIGNED",
  serviceId: options.serviceId,
  startAt: "2030-01-02T04:30:00Z",
  endAt: "2030-01-02T05:00:00Z",
};

test("synchronous transport failures preserve a read-only Partner visit until a fresh read", async () => {
  const lostConnection = () => {
    throw new Error("synthetic transport failure");
  };
  const readVisit = () =>
    Promise.resolve(globalThis.Response.json({ jobs: [visit] }));
  const responses = [
    readVisit,
    lostConnection,
    () => Promise.resolve({ status: 200, text: lostConnection }),
    readVisit,
  ];
  const requests = [];
  const client = createOfferClient(options, (url, init) => {
    requests.push([new globalThis.URL(url).pathname, init.method]);
    return responses.shift()();
  });
  let state;
  const flow = createExecutionFlow(client, visit.bookingId, (next) => {
    state = next;
  });

  await flow.refresh();
  assert.deepEqual(state, { kind: "ready", job: visit });
  const gesture = { job: state.job, action: "en-route" };
  for (let failure = 0; failure < 2; failure++) {
    await flow.refresh();
    assert.deepEqual(state, { kind: "unavailable", lastVerified: visit });
    await flow.refresh(gesture);
  }
  await flow.refresh();
  assert.deepEqual(state, { kind: "ready", job: visit });
  assert.deepEqual(requests, Array(4).fill(["/v1/partners/me/jobs", "GET"]));
});

test("invalid Partner acceptance intents never reach transport", async (t) => {
  const offer = {
    id: "42000000-0000-4000-8000-000000000001",
    bookingId: visit.bookingId,
    serviceId: options.serviceId,
    version: 1,
    status: "OPEN",
    expiresAt: "2030-01-02T04:00:00Z",
    startAt: visit.startAt,
    endAt: visit.endAt,
  };
  function clientWithRequests() {
    const requests = [];
    const client = createOfferClient(options, async (url, init) => {
      requests.push([new globalThis.URL(url).pathname, init.method]);
      return globalThis.Response.json({
        id: offer.id,
        bookingId: offer.bookingId,
        version: 2,
        status: "ACCEPTED",
        acceptedAt: "2030-01-02T03:59:00Z",
      });
    });
    return { client, requests };
  }
  for (const invalid of [
    { bookingId: "invalid" },
    { serviceId: "10000000-0000-4000-8000-000000000002" },
    { status: "ACCEPTED" },
    { version: 0 },
    { version: 1.5 },
    { version: 2_147_483_647 },
    { expiresAt: "2030-01-02T04:31:00Z" },
    { endAt: offer.startAt },
  ]) {
    await t.test(JSON.stringify(invalid), async () => {
      const { client, requests } = clientWithRequests();
      await assert.rejects(
        client.accept({ ...offer, ...invalid }, "synthetic-key"),
        /Invalid test acceptance intent/,
      );
      assert.equal(requests.length, 0);
    });
  }
  await t.test(
    "valid displayed offer still sends exactly one acceptance",
    async () => {
      const { client, requests } = clientWithRequests();
      const receipt = await client.accept(offer, "synthetic-key");
      assert.equal(receipt.bookingId, offer.bookingId);
      assert.deepEqual(requests, [[`/v1/offers/${offer.id}/accept`, "POST"]]);
    },
  );
});
