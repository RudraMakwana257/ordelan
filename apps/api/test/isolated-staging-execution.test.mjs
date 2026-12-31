import assert from "node:assert/strict";
import test from "node:test";
import { IsolatedStagingExecution } from "../dist/booking/isolated-staging-execution.js";

const scope = { customerId: "customer", partnerId: "partner", slotId: "slot" };
const input = { bookingId: "booking", bookingVersion: 2, key: "same" };
const receipt = { bookingId: "booking", version: 3, status: "EN_ROUTE" };
const current = {
  bookingId: "booking",
  version: 7,
  status: "COMPLETED",
  serviceId: "service",
  startAt: "2030-01-01T10:00:00Z",
  endAt: "2030-01-01T10:30:00Z",
};

function fixture(saved, job = current) {
  const trace = [];
  const execution = new IsolatedStagingExecution(
    {
      async transaction(work) {
        return work({
          async claim(command) {
            trace.push("claim");
            assert.equal(command.actorId, scope.partnerId);
            assert.equal(command.operation, "en-route");
            assert.equal(command.key, input.key);
            return saved;
          },
          async lockJob(id, lockedScope) {
            trace.push("lock");
            assert.equal(id, input.bookingId);
            assert.equal(lockedScope, scope);
            return job;
          },
          async append() {
            assert.fail("A replay must never write another transition");
          },
        });
      },
    },
    scope,
  );
  return { execution, trace };
}

for (const [name, saved, job] of [
  ["wrong booking", { ...receipt, bookingId: "other" }, current],
  ["wrong version", { ...receipt, version: 2 }, current],
  ["wrong transition status", { ...receipt, status: "ARRIVED" }, current],
  [
    "receipt ahead of the locked booking",
    receipt,
    { ...current, version: 2, status: "ASSIGNED" },
  ],
]) {
  test(`execution rejects replay with ${name}`, async () => {
    const { execution, trace } = fixture(saved, job);
    await assert.rejects(execution.advance("partner", "en-route", input), {
      code: "SERVICE_UNAVAILABLE",
    });
    assert.deepEqual(trace, ["claim", "lock"]);
  });
}

test("execution reauthorizes the booking before a historical replay", async () => {
  const { execution, trace } = fixture(receipt, null);
  await assert.rejects(execution.advance("partner", "en-route", input), {
    code: "NOT_FOUND",
  });
  assert.deepEqual(trace, ["claim", "lock"]);
});

test("execution returns the matching historical receipt after later transitions", async () => {
  const { execution, trace } = fixture(receipt);
  assert.deepEqual(
    await execution.advance("partner", "en-route", input),
    receipt,
  );
  assert.deepEqual(trace, ["claim", "lock"]);
});

test("execution rejects a different actor before claiming a replay", async () => {
  const { execution, trace } = fixture(receipt);
  await assert.rejects(execution.advance("other", "en-route", input), {
    code: "NOT_FOUND",
  });
  assert.deepEqual(trace, []);
});
