import assert from "node:assert/strict";
import test from "node:test";
import { createExecutionFlow } from "./execution-flow.ts";
import {
  createOfferClient,
  PartnerJobReadUnavailable,
} from "./offer-client.ts";

const options = {
  origin: "https://127.0.0.1:18443",
  bearer: "signed.test.fixture",
  serviceId: "10000000-0000-4000-8000-000000000001",
};
const assigned = {
  bookingId: "32000000-0000-4000-8000-000000000001",
  version: 2,
  status: "ASSIGNED",
  serviceId: options.serviceId,
  startAt: "2030-01-02T04:30:00Z",
  endAt: "2030-01-02T05:00:00Z",
};
const onWay = { ...assigned, version: 3, status: "EN_ROUTE" };
const arrived = { ...assigned, version: 4, status: "ARRIVED" };

test("execution read distinguishes transport failures from denied and invalid data", async () => {
  const responses = [
    new Error("offline"),
    new globalThis.Response("unavailable", { status: 503 }),
    new globalThis.Response("denied", { status: 403 }),
    new globalThis.Response("missing", { status: 404 }),
    new globalThis.Response("not JSON"),
    globalThis.Response.json({ jobs: [{ ...onWay, version: 2 }] }),
    globalThis.Response.json({ jobs: [onWay] }),
  ];
  const client = createOfferClient(options, async () => {
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return next;
  });
  for (let i = 0; i < 2; i++)
    await assert.rejects(client.listJobs(), PartnerJobReadUnavailable);
  for (let i = 0; i < 4; i++)
    await assert.rejects(
      client.listJobs(),
      (error) => !(error instanceof PartnerJobReadUnavailable),
    );
  assert.deepEqual(await client.listJobs(), onWay);
});

test("a delayed gesture cannot advance the refreshed job; offline snapshots remain read only", async () => {
  const responses = [
    assigned,
    onWay,
    new PartnerJobReadUnavailable("offline"),
    new PartnerJobReadUnavailable("offline again"),
    { ...onWay },
    arrived,
    new Error("denied"),
  ];
  const writes = [];
  const states = [];
  const flow = createExecutionFlow(
    {
      async listJobs() {
        const next = responses.shift();
        if (next instanceof Error) throw next;
        return next;
      },
      async advanceJob(job) {
        writes.push(job);
      },
    },
    assigned.bookingId,
    (state) => states.push(state),
  );
  const latest = () => states.at(-1);
  await flow.refresh();
  const oldGesture = { job: latest().job, action: "en-route" };
  await flow.refresh(oldGesture);
  assert.equal(latest().job, onWay);
  await flow.refresh(oldGesture);
  assert.deepEqual(writes, [assigned]);
  const currentGesture = { job: latest().job, action: "arrive" };
  await flow.refresh();
  assert.deepEqual(latest(), { kind: "unavailable", lastVerified: onWay });
  assert.deepEqual(states.at(-2), { kind: "loading", lastVerified: onWay });
  await flow.refresh(currentGesture);
  assert.deepEqual(writes, [assigned]);
  await flow.refresh();
  assert.deepEqual(latest(), { kind: "unavailable", lastVerified: onWay });
  await flow.refresh();
  assert.equal(latest().kind, "ready");
  await flow.refresh(currentGesture);
  assert.deepEqual(writes, [assigned]);
  const freshGesture = { job: latest().job, action: "arrive" };
  await flow.refresh({ ...freshGesture, action: "start" });
  assert.deepEqual(writes, [assigned]);
  await flow.refresh(freshGesture);
  assert.deepEqual(writes, [assigned, onWay]);
  assert.equal(latest().job, arrived);
  await flow.refresh();
  assert.deepEqual(latest(), { kind: "unavailable" });
  flow.dispose();
  await flow.refresh(freshGesture);
  assert.deepEqual(writes, [assigned, onWay]);
});

test("wrong booking and empty fresh reads clear or reject a prior snapshot", async () => {
  const states = [];
  const responses = [
    assigned,
    { ...assigned, bookingId: "wrong" },
    assigned,
    null,
  ];
  const flow = createExecutionFlow(
    {
      async listJobs() {
        return responses.shift();
      },
      async advanceJob() {
        throw Error("unexpected");
      },
    },
    assigned.bookingId,
    (state) => states.push(state),
  );
  await flow.refresh();
  await flow.refresh();
  assert.deepEqual(states.at(-1), { kind: "unavailable" });
  await flow.refresh();
  await flow.refresh();
  assert.deepEqual(states.at(-1), { kind: "unavailable" });
});

test("an older read keeps the newer visit read-only until a current read arrives", async () => {
  const states = [];
  const writes = [];
  const responses = [onWay, assigned, assigned, { ...onWay }, arrived];
  const flow = createExecutionFlow(
    {
      async listJobs() {
        return responses.shift();
      },
      async advanceJob(job) {
        writes.push(job);
      },
    },
    assigned.bookingId,
    (state) => states.push(state),
  );
  const latest = () => states.at(-1);
  await flow.refresh();
  await flow.refresh();
  assert.deepEqual(latest(), { kind: "unavailable", lastVerified: onWay });
  await flow.refresh({ job: assigned, action: "en-route" });
  assert.deepEqual(writes, []);
  await flow.refresh();
  assert.deepEqual(latest(), { kind: "unavailable", lastVerified: onWay });
  await flow.refresh();
  assert.deepEqual(latest(), { kind: "ready", job: onWay });
  await flow.refresh({ job: latest().job, action: "arrive" });
  assert.deepEqual(writes, [onWay]);
  assert.deepEqual(latest(), { kind: "ready", job: arrived });
});

test("clearing a displayed visit does not make an older version actionable", async () => {
  const responses = [onWay, new Error("invalid read"), assigned, arrived];
  let state;
  const flow = createExecutionFlow(
    {
      async listJobs() {
        const next = responses.shift();
        if (next instanceof Error) throw next;
        return next;
      },
      async advanceJob() {
        assert.fail("A refresh must not send a write");
      },
    },
    assigned.bookingId,
    (next) => (state = next),
  );
  await flow.refresh();
  assert.deepEqual(state, { kind: "ready", job: onWay });
  await flow.refresh();
  assert.deepEqual(state, { kind: "unavailable" });
  await flow.refresh();
  assert.deepEqual(state, { kind: "unavailable" });
  await flow.refresh();
  assert.deepEqual(state, { kind: "ready", job: arrived });
});

for (const acknowledged of [true, false]) {
  test(`a pre-action job read after a ${acknowledged ? "verified" : "lost"} receipt`, async () => {
    const reads = [assigned, { ...assigned }, { ...assigned }, onWay];
    const writes = [];
    let state;
    const flow = createExecutionFlow(
      {
        async listJobs() {
          return reads.shift();
        },
        async advanceJob(job) {
          writes.push(job);
          if (!acknowledged) throw new Error("response lost");
        },
      },
      assigned.bookingId,
      (next) => (state = next),
    );
    await flow.refresh();
    await flow.refresh({ job: state.job, action: "en-route" });
    for (let index = 0; index < 2; index++) {
      assert.deepEqual(
        state,
        acknowledged
          ? { kind: "unavailable", lastVerified: assigned }
          : { kind: "ready", job: assigned },
      );
      await flow.refresh();
    }
    assert.deepEqual(state, { kind: "ready", job: onWay });
    assert.deepEqual(writes, [assigned]);
  });
}
