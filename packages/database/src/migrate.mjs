import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { parseLocalMigrationUrl } from "./local-url.mjs";
import { assertAppliedMigrationsMatch } from "./migration-history.mjs";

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
try {
  await client.connect();
  connected = true;
  const identity = await client.query(
    "SELECT session_user AS role, current_database() AS database",
  );
  if (
    identity.rows[0]?.role !== "ordelan_migrator" ||
    identity.rows[0]?.database !== "ordelan_local"
  ) {
    throw new Error(
      "Migration connection must use ordelan_migrator on ordelan_local",
    );
  }
  await client.query(`SET lock_timeout = '${migrationLockTimeoutSeconds}s'`);
  try {
    await client.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [
      migrationLockKey,
    ]);
    lockHeld = true;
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
  } finally {
    await client.query("RESET lock_timeout");
  }
  await assertAppliedMigrationsMatch(
    client,
    readMigrationFiles({ migrationsFolder }),
  );
  await migrate(drizzle(client), migrationConfig);
} finally {
  try {
    if (lockHeld) {
      await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [
        migrationLockKey,
      ]);
    }
  } finally {
    if (connected) await client.end();
  }
}
