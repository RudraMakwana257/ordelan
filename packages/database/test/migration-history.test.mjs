import assert from "node:assert/strict";
import test from "node:test";
import {
  assertAppliedMigrationsMatch,
  MigrationHistoryMismatchError,
} from "../src/migration-history.mjs";

const migrations = [
  { folderMillis: 1_700_000_000_000, hash: "first-hash" },
  { folderMillis: 1_700_000_000_001, hash: "second-hash" },
];

function clientWith({ table = "ordelan_meta.migration_journal", rows = [] }) {
  const queries = [];
  return {
    queries,
    async query(sql) {
      queries.push(sql);
      if (queries.length === 1) return { rows: [{ journal: table }] };
      return { rows };
    },
  };
}

test("a fresh database without a migration journal is accepted", async () => {
  const client = clientWith({ table: null });
  await assertAppliedMigrationsMatch(client, migrations);
  assert.equal(client.queries.length, 1);
});

test("an exact applied prefix of the checked-in history is accepted", async () => {
  const client = clientWith({
    rows: [
      {
        hash: migrations[0].hash,
        created_at: String(migrations[0].folderMillis),
      },
    ],
  });
  await assertAppliedMigrationsMatch(client, migrations);
  assert.equal(client.queries.length, 2);
});

for (const [name, rows] of [
  [
    "changed migration content",
    [
      {
        hash: "different-hash",
        created_at: String(migrations[0].folderMillis),
      },
    ],
  ],
  [
    "reordered migration timestamp",
    [
      {
        hash: migrations[0].hash,
        created_at: String(migrations[1].folderMillis),
      },
    ],
  ],
]) {
  test(`${name} is rejected before new migrations run`, async () => {
    const client = clientWith({ rows });
    await assert.rejects(
      assertAppliedMigrationsMatch(client, migrations),
      MigrationHistoryMismatchError,
    );
  });
}

test("a database journal longer than the checked-in history is rejected", async () => {
  const rows = [
    ...migrations,
    { folderMillis: 1_700_000_000_002, hash: "third" },
  ].map(({ folderMillis, hash }) => ({
    hash,
    created_at: String(folderMillis),
  }));
  const client = clientWith({ rows });
  await assert.rejects(
    assertAppliedMigrationsMatch(client, migrations),
    /more applied migrations than the checked-in journal/,
  );
});

test("an unexpected journal identity fails closed", async () => {
  const client = clientWith({ table: "public.migration_journal" });
  await assert.rejects(
    assertAppliedMigrationsMatch(client, migrations),
    /Could not identify the migration journal/,
  );
  assert.equal(client.queries.length, 1);
});
