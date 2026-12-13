import assert from "node:assert/strict";
import { test } from "node:test";
import { consumeOutboxEvent } from "../dist/outbox/consume-once.js";

const receipt = {
  consumer: "projection",
  eventId: "11111111-1111-4111-8111-111111111111",
};

function fakeClient({ inserted = 1, commit = "COMMIT", rollbackError } = {}) {
  const commands = [];
  const client = {
    async query(statement, values) {
      const command = statement.split(/\s+/, 1)[0];
      commands.push(command);
      if (command === "INSERT") {
        assert.match(statement, /INSERT INTO ordelan\.consumed_events/);
        assert.deepEqual(values, [receipt.consumer, receipt.eventId]);
        return { command, rowCount: inserted };
      }
      if (command === "ROLLBACK" && rollbackError) throw rollbackError;
      return {
        command: command === "COMMIT" ? commit : command,
        rowCount: null,
      };
    },
  };
  return { client, commands };
}

test("applies a first delivery in the receipt transaction", async () => {
  const { client, commands } = fakeClient();
  const applied = await consumeOutboxEvent(
    client,
    receipt,
    async (transaction) => {
      assert.equal(transaction, client);
      await transaction.query("UPDATE");
    },
  );
  assert.equal(applied, true);
  assert.deepEqual(commands, ["BEGIN", "INSERT", "UPDATE", "COMMIT"]);
});

test("skips the projection for a duplicate receipt", async () => {
  const { client, commands } = fakeClient({ inserted: 0 });
  const applied = await consumeOutboxEvent(client, receipt, () => {
    assert.fail("Duplicate delivery ran the projection");
  });
  assert.equal(applied, false);
  assert.deepEqual(commands, ["BEGIN", "INSERT", "COMMIT"]);
});

test("a rolled-back commit is not acknowledged", async () => {
  const { client, commands } = fakeClient({ commit: "ROLLBACK" });
  await assert.rejects(
    consumeOutboxEvent(client, receipt, async () => {}),
    /did not commit/,
  );
  assert.deepEqual(commands, ["BEGIN", "INSERT", "COMMIT", "ROLLBACK"]);
});

test("preserves both failures when the effect and rollback fail", async () => {
  const effectError = new Error("effect failed");
  const rollbackError = new Error("connection closed");
  const { client, commands } = fakeClient({ rollbackError });
  await assert.rejects(
    consumeOutboxEvent(client, receipt, () => {
      throw effectError;
    }),
    (error) =>
      error instanceof AggregateError &&
      error.cause === rollbackError &&
      error.errors[0] === effectError &&
      error.errors[1] === rollbackError,
  );
  assert.deepEqual(commands, ["BEGIN", "INSERT", "ROLLBACK"]);
});
