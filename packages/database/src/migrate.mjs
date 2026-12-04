import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

const connectionString = process.env.DATABASE_MIGRATION_URL;
if (!connectionString) {
  throw new Error(
    "DATABASE_MIGRATION_URL must identify the restricted migration role",
  );
}

const pool = new pg.Pool({
  connectionString,
  max: 1,
  connectionTimeoutMillis: 5000,
});
try {
  const identity = await pool.query(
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
  await migrate(drizzle(pool), {
    migrationsFolder: new URL("../migrations", import.meta.url).pathname,
    migrationsSchema: "ordelan_meta",
    migrationsTable: "migration_journal",
  });
} finally {
  await pool.end();
}
