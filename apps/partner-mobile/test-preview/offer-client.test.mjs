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
