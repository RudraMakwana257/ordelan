import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { isIP } from "node:net";
import { fileURLToPath } from "node:url";
import pg from "pg";

const connectionString = process.env.DATABASE_MIGRATION_URL;
if (!connectionString) {
  throw new Error(
    "DATABASE_MIGRATION_URL must identify the restricted migration role",
  );
}

const databaseUrl = parseLocalDatabaseUrl(connectionString);
const client = new pg.Client({
  connectionString: databaseUrl.href,
  connectionTimeoutMillis: 30000,
});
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
  await client.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [
    "ordelan:packages/database:migrations",
  ]);
  lockHeld = true;
  await migrate(drizzle(client), {
    migrationsFolder: fileURLToPath(new URL("../migrations", import.meta.url)),
    migrationsSchema: "ordelan_meta",
    migrationsTable: "migration_journal",
  });
} finally {
  try {
    if (lockHeld) {
      await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [
        "ordelan:packages/database:migrations",
      ]);
    }
  } finally {
    if (connected) await client.end();
  }
}

function parseLocalDatabaseUrl(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("DATABASE_MIGRATION_URL must be a valid PostgreSQL URL");
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const localHost =
    host === "localhost" ||
    (isIP(host) === 4 && host.startsWith("127.")) ||
    (isIP(host) === 6 && host === "::1");
  if (!["postgres:", "postgresql:"].includes(parsed.protocol) || !localHost) {
    throw new Error(
      "DATABASE_MIGRATION_URL must target localhost or a loopback IP",
    );
  }
  return parsed;
}
