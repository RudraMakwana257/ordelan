import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readMigrationFiles } from "drizzle-orm/migrator";
import pg from "pg";
import {
  assertAppliedMigrationsMatch,
  MigrationHistoryMismatchError,
} from "../src/migration-history.mjs";

const migrationsFolder = fileURLToPath(
  new URL("../migrations", import.meta.url),
);

test("the real journal rejects altered applied migration content", async () => {
  const connectionString = process.env.DATABASE_MIGRATION_URL;
  assert.ok(connectionString, "Set DATABASE_MIGRATION_URL");
  const client = new pg.Client({
    connectionString,
    connectionTimeoutMillis: 1000,
  });
  await client.connect();
  try {
    const migrations = readMigrationFiles({ migrationsFolder });
    await assertAppliedMigrationsMatch(client, migrations);

    await client.query("BEGIN");
    await client.query(`
      UPDATE ordelan_meta.migration_journal
      SET hash = repeat('0', 64)
      WHERE id = (SELECT min(id) FROM ordelan_meta.migration_journal)
    `);
    await assert.rejects(
      assertAppliedMigrationsMatch(client, migrations),
      MigrationHistoryMismatchError,
    );
  } finally {
    await client.query("ROLLBACK");
    await client.end();
  }
});
