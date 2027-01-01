import assert from "node:assert/strict";
import test from "node:test";
import {
  assertAppliedMigrationsMatch,
  assertLocalMigrationIdentity,
  MigrationHistoryMismatchError,
} from "../src/local-url.mjs";

const migrations = [
  { folderMillis: 1_700_000_000_000, hash: "first-hash" },
  { folderMillis: 1_700_000_000_001, hash: "second-hash" },
];

function clientWith({
  table = {
    schema_name: "ordelan_meta",
    relation_name: "migration_journal",
    relation_kind: "r",
    persistence: "p",
  },
  rows = [],
}) {
  const queries = [];
  return {
    queries,
    async query(sql) {
      queries.push(sql);
      if (queries.length === 1) return { rows: table === null ? [] : [table] };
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

for (const [name, timestamp] of [
  ["duplicate", migrations[0].folderMillis],
  ["decreasing", migrations[0].folderMillis - 1],
  ["fractional", migrations[1].folderMillis + 0.5],
  ["unsafe", Number.MAX_SAFE_INTEGER + 1],
  ["string", String(migrations[1].folderMillis)],
  ["missing", undefined],
]) {
  test(`a ${name} source timestamp fails before checking the database`, async () => {
    const client = clientWith({
      rows: [
        {
          hash: migrations[0].hash,
          created_at: String(migrations[0].folderMillis),
        },
      ],
    });
    const history = [
      migrations[0],
      { ...migrations[1], folderMillis: timestamp },
    ];
    await assert.rejects(assertAppliedMigrationsMatch(client, history), {
      name: "MigrationHistoryMismatchError",
      message: /migration 2.*timestamp/i,
    });
    assert.equal(client.queries.length, 0);
  });
}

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
  const client = clientWith({
    table: { schema_name: "public", relation_name: "migration_journal" },
  });
  await assert.rejects(
    assertAppliedMigrationsMatch(client, migrations),
    /Could not identify the migration journal/,
  );
  assert.equal(client.queries.length, 1);
});

for (const [name, relation_kind, persistence] of [
  ["view", "v", "p"],
  ["materialized view", "m", "p"],
  ["partitioned table", "p", "p"],
  ["unlogged table", "r", "u"],
]) {
  test(`a ${name} cannot act as the migration journal`, async () => {
    const client = clientWith({
      table: {
        schema_name: "ordelan_meta",
        relation_name: "migration_journal",
        relation_kind,
        persistence,
      },
    });
    await assert.rejects(
      assertAppliedMigrationsMatch(client, migrations),
      MigrationHistoryMismatchError,
    );
    assert.equal(client.queries.length, 1);
  });
}

const migrationIdentity = {
  login: "ordelan_migrator",
  role: "ordelan_migrator",
  database: "ordelan_local",
};

test("the expected local migration login, effective role and database are accepted", async () => {
  const client = {
    async query(sql) {
      assert.match(sql, /session_user AS login/);
      assert.match(sql, /current_user AS role/);
      assert.match(sql, /current_database\(\) AS database/);
      return { rows: [migrationIdentity] };
    },
  };
  await assertLocalMigrationIdentity(client);
});

for (const [field, unexpected] of [
  ["login", "ordelan_bootstrap"],
  ["role", "ordelan_runtime"],
  ["database", "postgres"],
]) {
  test(`an unexpected migration ${field} fails closed`, async () => {
    const client = {
      query: async () => ({
        rows: [{ ...migrationIdentity, [field]: unexpected }],
      }),
    };
    await assert.rejects(
      assertLocalMigrationIdentity(client),
      /must use ordelan_migrator on ordelan_local/,
    );
  });
}
