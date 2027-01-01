import assert from "node:assert/strict";
import test from "node:test";
import { PostgresIsolatedFounderQueue } from "../dist/booking/isolated-founder-queue.js";

const scope = { founderId: "founder", customerId: "customer", slotId: "slot" };

function queueWithIdentity(identity) {
  const calls = [];
  const queue = new PostgresIsolatedFounderQueue(
    {
      async connect() {
        calls.push("connect");
        return {
          async query(sql, values) {
            if (sql.includes("current_database()")) {
              calls.push("identity");
              if (identity instanceof Error) throw identity;
              return { rows: [{ ok: identity }] };
            }
            calls.push(["queue", values]);
            return { rows: [] };
          },
          release(discard = false) {
            calls.push(["release", discard]);
          },
        };
      },
    },
    scope,
  );
  return { queue, calls };
}

test("founder queue refuses an unrelated actor without acquiring a connection", async () => {
  const { queue, calls } = queueWithIdentity(true);
  await assert.rejects(queue.list("another-founder"), { code: "FORBIDDEN" });
  assert.deepEqual(calls, []);
});

test("founder queue reads only after verifying the fixture connection", async () => {
  const { queue, calls } = queueWithIdentity(true);
  assert.deepEqual(await queue.list(scope.founderId), { requests: [] });
  assert.deepEqual(calls, [
    "connect",
    "identity",
    ["queue", [scope.customerId, scope.slotId]],
    ["release", false],
  ]);
});

test("founder queue discards a connection outside the expected fixture", async () => {
  const { queue, calls } = queueWithIdentity(false);
  await assert.rejects(queue.list(scope.founderId), {
    code: "SERVICE_UNAVAILABLE",
  });
  assert.deepEqual(calls, ["connect", "identity", ["release", true]]);
});

test("founder queue discards a connection when identity verification throws", async () => {
  const failure = new Error("synthetic identity query failure");
  const { queue, calls } = queueWithIdentity(failure);
  const result = queue.list(scope.founderId);
  await assert.rejects(result, (error) => error === failure);
  assert.deepEqual(calls, ["connect", "identity", ["release", true]]);
});
