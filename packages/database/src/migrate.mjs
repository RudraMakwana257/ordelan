import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import pg from "pg";
import {
  assertAppliedMigrationsMatch,
  assertLocalMigrationIdentity,
  parseLocalMigrationUrl,
} from "./local-url.mjs";

const connectionString = process.env.DATABASE_MIGRATION_URL;
if (!connectionString) {
  throw new Error(
    "DATABASE_MIGRATION_URL must identify the restricted migration role",
  );
}

const databaseUrl = parseLocalMigrationUrl(connectionString);
const client = new pg.Client({
  connectionString: databaseUrl.href,
  connectionTimeoutMillis: 30000,
});
const migrationLockKey = "ordelan:packages/database:migrations";
const migrationLockTimeoutSeconds = 5;
const migrationsFolder = fileURLToPath(
  new URL("../migrations", import.meta.url),
);
const migrationConfig = {
  migrationsFolder,
  migrationsSchema: "ordelan_meta",
  migrationsTable: "migration_journal",
};
let connected = false;
let lockHeld = false;
const failures = [];
try {
  await client.connect();
  connected = true;
  await assertLocalMigrationIdentity(client);
  await client.query(`SET lock_timeout = '${migrationLockTimeoutSeconds}s'`);
  try {
    await client.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [
      migrationLockKey,
    ]);
  } catch (error) {
    if (error.code === "55P03") {
      const timeoutError = new Error(
        `Timed out acquiring the migration advisory lock after ${migrationLockTimeoutSeconds} seconds`,
        { cause: error },
      );
      timeoutError.name = "MigrationLockTimeoutError";
      throw timeoutError;
    }
    throw error;
  }
  lockHeld = true;
  // Only a session that will run migrations needs its timeout restored.
  await client.query("RESET lock_timeout");
  await assertAppliedMigrationsMatch(
    client,
    readMigrationFiles({ migrationsFolder }),
  );
  await migrate(drizzle(client), migrationConfig);
} catch (error) {
  failures.push(error);
} finally {
  try {
    if (lockHeld) {
      await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [
        migrationLockKey,
      ]);
    }
  } catch (error) {
    failures.push(error);
  }
  try {
    if (connected) await client.end();
  } catch (error) {
    failures.push(error);
  }
}
if (failures.length > 1)
  throw new AggregateError(failures, "Migration and cleanup reported errors", {
    cause: failures[0],
  });
if (failures.length === 1) throw failures[0];
