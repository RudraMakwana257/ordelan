import assert from "node:assert/strict";
import test from "node:test";
import { PostgresIsolatedExecution } from "../dist/booking/postgres-isolated-execution.js";

const begin = "BEGIN ISOLATION LEVEL READ COMMITTED";

function executionConnection(replies) {
  const commands = [];
  const releases = [];
  const store = new PostgresIsolatedExecution({
    async connect() {
      return {
        async query(sql) {
          if (commands.length === 0) {
            assert.match(sql, /current_database/);
            commands.push("identity");
            return { rows: [{ ok: true }] };
          }
          commands.push(sql);
          const reply = replies[sql];
          if (reply instanceof Error) throw reply;
          return { command: reply };
        },
        release(discard) {
          releases.push(discard);
        },
      };
    },
  });
  return { store, commands, releases };
}

test("execution work only starts after PostgreSQL confirms BEGIN", async () => {
  const { store, commands, releases } = executionConnection({
    [begin]: "SELECT",
    COMMIT: "COMMIT",
    ROLLBACK: "ROLLBACK",
  });

  let started = false;
  await assert.rejects(
    store.transaction(async () => {
      started = true;
    }),
    { code: "SERVICE_UNAVAILABLE" },
  );
  assert.equal(started, false);
  assert.deepEqual(commands, ["identity", begin, "ROLLBACK"]);
  assert.deepEqual(releases, [false]);
});

test("execution returns work only after PostgreSQL confirms COMMIT", async () => {
  const { store, commands, releases } = executionConnection({
    [begin]: "BEGIN",
    COMMIT: "COMMIT",
  });
  const receipt = { bookingId: "synthetic-booking" };
  const result = await store.transaction(async () => {
    assert.deepEqual(commands, ["identity", begin]);
    return receipt;
  });
  assert.equal(result, receipt);
  assert.deepEqual(commands, ["identity", begin, "COMMIT"]);
  assert.deepEqual(releases, [false]);
});

test("execution rejects a receipt after an unconfirmed COMMIT", async () => {
  const { store, commands, releases } = executionConnection({
    [begin]: "BEGIN",
    COMMIT: "ROLLBACK",
    ROLLBACK: "ROLLBACK",
  });
  await assert.rejects(
    store.transaction(async () => {
      assert.deepEqual(commands, ["identity", begin]);
      return { bookingId: "synthetic-booking" };
    }),
    { code: "SERVICE_UNAVAILABLE" },
  );
  assert.deepEqual(commands, ["identity", begin, "COMMIT", "ROLLBACK"]);
  assert.deepEqual(releases, [false]);
});

for (const [name, reply, discard] of [
  ["confirmed rollback", "ROLLBACK", false],
  ["unconfirmed rollback", "SELECT", true],
  ["rejected rollback", new Error("synthetic rollback failure"), true],
]) {
  test(`execution keeps the original failure after ${name}`, async () => {
    const { store, commands, releases } = executionConnection({
      [begin]: "BEGIN",
      ROLLBACK: reply,
    });
    const failure = new Error("synthetic execution failure");
    await assert.rejects(
      store.transaction(async () => {
        throw failure;
      }),
      (error) => error === failure,
    );
    assert.deepEqual(commands, ["identity", begin, "ROLLBACK"]);
    assert.deepEqual(releases, [discard]);
  });
}
