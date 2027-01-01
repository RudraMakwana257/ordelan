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

function fixture(saved, job = current, appended) {
  const trace = [];
  const execution = new IsolatedStagingExecution(
    {
      async transaction(work) {
        const result = await work({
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
            assert.ok(appended, "A replay must never write another transition");
            trace.push("append");
            return appended;
          },
        });
        trace.push("commit");
        return result;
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
    "status inconsistent with the locked booking at the same version",
    receipt,
    { ...current, version: receipt.version, status: "ARRIVED" },
  ],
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

test("execution returns a receipt matching the locked booking at the same version", async () => {
  const { execution, trace } = fixture(receipt, {
    ...current,
    version: receipt.version,
    status: receipt.status,
  });
  assert.deepEqual(
    await execution.advance("partner", "en-route", input),
    receipt,
  );
  assert.deepEqual(trace, ["claim", "lock", "commit"]);
});

test("execution returns the matching historical receipt after later transitions", async () => {
  const { execution, trace } = fixture(receipt);
  assert.deepEqual(
    await execution.advance("partner", "en-route", input),
    receipt,
  );
  assert.deepEqual(trace, ["claim", "lock", "commit"]);
});

test("execution rejects a different actor before claiming a replay", async () => {
  const { execution, trace } = fixture(receipt);
  await assert.rejects(execution.advance("other", "en-route", input), {
    code: "NOT_FOUND",
  });
  assert.deepEqual(trace, []);
});

const assigned = { ...current, version: 2, status: "ASSIGNED" };

for (const [name, invalid] of [
  ["wrong booking", { ...receipt, bookingId: "other" }],
  ["wrong version", { ...receipt, version: 4 }],
  ["wrong transition status", { ...receipt, status: "ARRIVED" }],
]) {
  test(`execution rolls back a fresh transition with ${name}`, async () => {
    const { execution, trace } = fixture(null, assigned, invalid);
    await assert.rejects(execution.advance("partner", "en-route", input), {
      code: "SERVICE_UNAVAILABLE",
    });
    assert.deepEqual(trace, ["claim", "lock", "append"]);
  });
}

test("execution commits a fresh transition with a matching receipt", async () => {
  const { execution, trace } = fixture(null, assigned, receipt);
  assert.deepEqual(
    await execution.advance("partner", "en-route", input),
    receipt,
  );
  assert.deepEqual(trace, ["claim", "lock", "append", "commit"]);
});

test("execution cannot transition a different locked booking", async () => {
  const wrong = { ...assigned, bookingId: "other" };
  const { execution, trace } = fixture(null, wrong, receipt);
  await assert.rejects(execution.advance("partner", "en-route", input), {
    code: "SERVICE_UNAVAILABLE",
  });
  assert.deepEqual(trace, ["claim", "lock"]);
});
