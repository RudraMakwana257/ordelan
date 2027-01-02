import assert from "node:assert/strict";
import { test } from "node:test";
import { consumeOutboxEvent } from "../dist/outbox/consume-once.js";

const receipt = {
  consumer: "projection",
  eventId: "11111111-1111-4111-8111-111111111111",
};
const duplicate = Object.assign(new Error("Receipt already exists"), {
  code: "23505",
  schema: "ordelan",
  table: "consumed_events",
  constraint: "consumed_events_pkey",
});

function fakeClient({
  inserted = 1,
  insertCommand = "INSERT",
  insertError,
  begin = "BEGIN",
  beginError,
  commit = "COMMIT",
  rollback = "ROLLBACK",
  rollbackError,
} = {}) {
  const commands = [];
  const tags = { BEGIN: begin, COMMIT: commit, ROLLBACK: rollback };
  const client = {
    async query(statement, values) {
      const command = statement.split(/\s+/, 1)[0];
      commands.push(command);
      if (command === "BEGIN" && beginError) throw beginError;
      if (command === "INSERT") {
        assert.match(statement, /INSERT INTO ordelan\.consumed_events/);
        assert.doesNotMatch(statement, /ON CONFLICT/);
        assert.deepEqual(values, [receipt.consumer, receipt.eventId]);
        if (insertError) throw insertError;
        return insertCommand === null
          ? { rowCount: inserted }
          : { command: insertCommand, rowCount: inserted };
      }
      if (command === "ROLLBACK" && rollbackError) throw rollbackError;
      return {
        command: tags[command] ?? command,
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
  const { client, commands } = fakeClient({ insertError: duplicate });
  const applied = await consumeOutboxEvent(client, receipt, () => {
    assert.fail("Duplicate delivery ran the projection");
  });
  assert.equal(applied, false);
  assert.deepEqual(commands, ["BEGIN", "INSERT", "ROLLBACK"]);
});

test("only the canonical receipt constraint counts as a duplicate", async (t) => {
  for (const details of [
    { code: "23503" },
    { schema: "another_schema" },
    { table: "another_table" },
    { constraint: "other_unique_constraint" },
  ]) {
    await t.test(JSON.stringify(details), async () => {
      const conflict = Object.assign(new Error("Unrelated database failure"), {
        ...duplicate,
        ...details,
      });
      const { client, commands } = fakeClient({ insertError: conflict });
      await assert.rejects(
        consumeOutboxEvent(client, receipt, () => {
          assert.fail("Unconfirmed receipt ran the projection");
        }),
        (error) => error === conflict,
      );
      assert.deepEqual(commands, ["BEGIN", "INSERT", "ROLLBACK"]);
    });
  }
});

test("an error from the effect is never acknowledged as a duplicate receipt", async () => {
  const { client, commands } = fakeClient();
  await assert.rejects(
    consumeOutboxEvent(client, receipt, async () => {
      throw duplicate;
    }),
    (error) => error === duplicate,
  );
  assert.deepEqual(commands, ["BEGIN", "INSERT", "ROLLBACK"]);
});

test("a duplicate receipt requires a confirmed rollback", async () => {
  const rollbackError = new Error("Lost rollback acknowledgement");
  const { client, commands } = fakeClient({
    insertError: duplicate,
    rollbackError,
  });
  await assert.rejects(
    consumeOutboxEvent(client, receipt, () => {
      assert.fail("Duplicate delivery ran the projection");
    }),
    (error) =>
      error instanceof AggregateError &&
      error.errors[0] === duplicate &&
      error.errors[1] === rollbackError,
  );
  assert.deepEqual(commands, ["BEGIN", "INSERT", "ROLLBACK"]);
});

test("an insert without a receipt cannot acknowledge the delivery", async () => {
  const { client, commands } = fakeClient({ inserted: 0 });
  await assert.rejects(
    consumeOutboxEvent(client, receipt, () => {
      assert.fail("Unconfirmed receipt ran the projection");
    }),
    /Unexpected outbox receipt insert result/,
  );
  assert.deepEqual(commands, ["BEGIN", "INSERT", "ROLLBACK"]);
});

test("a rolled-back commit is not acknowledged", async () => {
  const { client, commands } = fakeClient({ commit: "ROLLBACK" });
  await assert.rejects(
    consumeOutboxEvent(client, receipt, async () => {}),
    /did not commit/,
  );
  assert.deepEqual(commands, ["BEGIN", "INSERT", "COMMIT", "ROLLBACK"]);
});

test("an interrupted BEGIN attempts rollback before any receipt or effect", async () => {
  const beginError = new Error("BEGIN acknowledgement was lost");
  const { client, commands } = fakeClient({ beginError });
  await assert.rejects(
    consumeOutboxEvent(client, receipt, () => {
      assert.fail("Unconfirmed transaction ran the projection");
    }),
    (error) => error === beginError,
  );
  assert.deepEqual(commands, ["BEGIN", "ROLLBACK"]);
});

test("an unexpected BEGIN result fails closed and requires confirmed rollback", async () => {
  const { client, commands } = fakeClient({
    begin: "SELECT",
    rollback: "SELECT",
  });
  await assert.rejects(
    consumeOutboxEvent(client, receipt, () => {
      assert.fail("Unconfirmed transaction ran the projection");
    }),
    (error) =>
      error instanceof AggregateError &&
      error.errors[0]?.message ===
        "Outbox consumer transaction did not begin" &&
      error.cause?.message === "Outbox consumer transaction did not roll back",
  );
  assert.deepEqual(commands, ["BEGIN", "ROLLBACK"]);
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

for (const inserted of [0, 1]) {
  for (const insertCommand of ["UPDATE", null]) {
    test(`an unexpected insert command tag ${insertCommand} with rowCount ${inserted} rolls back`, async () => {
      const { client, commands } = fakeClient({ inserted, insertCommand });
      let applications = 0;
      await assert.rejects(
        consumeOutboxEvent(client, receipt, async () => {
          applications++;
        }),
        /Unexpected outbox receipt insert result/,
      );
      assert.equal(applications, 0);
      assert.deepEqual(commands, ["BEGIN", "INSERT", "ROLLBACK"]);
    });
  }
}
