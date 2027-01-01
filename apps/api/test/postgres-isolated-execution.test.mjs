import assert from "node:assert/strict";
import test from "node:test";
import { PostgresIsolatedExecution } from "../dist/booking/postgres-isolated-execution.js";

const begin = "BEGIN ISOLATION LEVEL READ COMMITTED";
const claim = {
  actorId: "synthetic-actor",
  operation: "en-route",
  key: "synthetic-key",
  hash: "synthetic-request-hash",
};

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
          let statement = sql;
          if (
            sql.startsWith("INSERT INTO ordelan.synthetic_execution_commands")
          )
            statement = "claim";
          if (sql.startsWith("SELECT c.request_hash")) statement = "receipt";
          if (sql.startsWith("INSERT INTO ordelan.synthetic_execution_history"))
            statement = "history";
          if (sql.startsWith("INSERT INTO ordelan.outbox_events"))
            statement = "outbox";
          if (sql.startsWith("UPDATE ordelan.synthetic_execution_commands"))
            statement = "finish";
          commands.push(statement);
          const reply = replies[statement];
          if (reply instanceof Error) throw reply;
          return typeof reply === "object"
            ? reply
            : { command: reply, rows: [] };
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

test("execution accepts a new claim acknowledged by PostgreSQL", async () => {
  const { store, commands } = executionConnection({
    [begin]: "BEGIN",
    claim: { command: "INSERT", rowCount: 1 },
    COMMIT: "COMMIT",
  });
  assert.equal(await store.transaction((tx) => tx.claim(claim)), null);
  assert.deepEqual(commands, ["identity", begin, "claim", "COMMIT"]);
});

test("execution reads the saved receipt after a confirmed claim conflict", async () => {
  const { store, commands } = executionConnection({
    [begin]: "BEGIN",
    claim: { command: "INSERT", rowCount: 0 },
    receipt: {
      rows: [
        {
          request_hash: claim.hash,
          booking_id: "synthetic-booking",
          version: 3,
          status: "EN_ROUTE",
        },
      ],
    },
    COMMIT: "COMMIT",
  });
  assert.deepEqual(await store.transaction((tx) => tx.claim(claim)), {
    bookingId: "synthetic-booking",
    version: 3,
    status: "EN_ROUTE",
  });
  assert.deepEqual(commands, ["identity", begin, "claim", "receipt", "COMMIT"]);
});

for (const [command, rowCount] of [
  ["INSERT", null],
  ["INSERT", 2],
  ["UPDATE", 0],
  ["UPDATE", 1],
  [undefined, 0],
  [undefined, 1],
]) {
  test(`execution rejects a claim acknowledged as ${command} ${rowCount}`, async () => {
    const { store, commands, releases } = executionConnection({
      [begin]: "BEGIN",
      claim: { command, rowCount },
      COMMIT: "COMMIT",
      ROLLBACK: "ROLLBACK",
    });
    await assert.rejects(
      store.transaction((tx) => tx.claim(claim)),
      {
        code: "SERVICE_UNAVAILABLE",
      },
    );
    assert.deepEqual(commands, ["identity", begin, "claim", "ROLLBACK"]);
    assert.deepEqual(releases, [false]);
  });
}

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

test("execution commits only acknowledged history and receipt-link writes", async (t) => {
  const job = {
    bookingId: "synthetic-booking",
    version: 2,
    status: "ASSIGNED",
  };
  const history = {
    command: "INSERT",
    rowCount: 1,
    rows: [{ booking_id: job.bookingId, version: 3, status: "EN_ROUTE" }],
  };
  const finish = { command: "UPDATE", rowCount: 1 };
  const afterHistory = ["identity", begin, "history", "outbox", "finish"];
  for (const [name, historyReply, finishReply, expected] of [
    ["valid acknowledgements", history, finish, [...afterHistory, "COMMIT"]],
    [
      "wrong history command",
      { ...history, command: "SELECT" },
      finish,
      ["identity", begin, "history", "ROLLBACK"],
    ],
    [
      "wrong history row count",
      { ...history, rowCount: 0 },
      finish,
      ["identity", begin, "history", "ROLLBACK"],
    ],
    [
      "missing history receipt",
      { ...history, rows: [] },
      finish,
      ["identity", begin, "history", "ROLLBACK"],
    ],
    [
      "duplicate history receipts",
      { ...history, rows: [...history.rows, ...history.rows] },
      finish,
      ["identity", begin, "history", "ROLLBACK"],
    ],
    [
      "wrong history booking",
      {
        ...history,
        rows: [{ ...history.rows[0], booking_id: "different-booking" }],
      },
      finish,
      ["identity", begin, "history", "ROLLBACK"],
    ],
    [
      "wrong history version",
      { ...history, rows: [{ ...history.rows[0], version: 4 }] },
      finish,
      ["identity", begin, "history", "ROLLBACK"],
    ],
    [
      "wrong history status",
      { ...history, rows: [{ ...history.rows[0], status: "ARRIVED" }] },
      finish,
      ["identity", begin, "history", "ROLLBACK"],
    ],
    [
      "wrong receipt-link command",
      history,
      { ...finish, command: "SELECT" },
      [...afterHistory, "ROLLBACK"],
    ],
  ]) {
    await t.test(name, async () => {
      const { store, commands } = executionConnection({
        [begin]: "BEGIN",
        history: historyReply,
        outbox: { command: "INSERT", rowCount: 1 },
        finish: finishReply,
        COMMIT: "COMMIT",
        ROLLBACK: "ROLLBACK",
      });
      const result = store.transaction((tx) =>
        tx.append(claim, job, "EN_ROUTE"),
      );
      if (name === "valid acknowledgements")
        assert.deepEqual(await result, {
          bookingId: job.bookingId,
          version: 3,
          status: "EN_ROUTE",
        });
      else await assert.rejects(result, { code: "SERVICE_UNAVAILABLE" });
      assert.deepEqual(commands, expected);
    });
  }
});
