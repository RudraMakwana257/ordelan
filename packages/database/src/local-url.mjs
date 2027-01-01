import { isIP } from "node:net";
import { URL } from "node:url";

export class MigrationHistoryMismatchError extends Error {
  constructor(message) {
    super(message);
    this.name = "MigrationHistoryMismatchError";
  }
}

export async function assertLocalMigrationIdentity(client) {
  const { rows } = await client.query(
    "SELECT session_user AS login, current_user AS role, current_database() AS database",
  );
  const [identity] = rows;
  if (
    identity?.login !== "ordelan_migrator" ||
    identity.role !== "ordelan_migrator" ||
    identity.database !== "ordelan_local"
  ) {
    throw new Error(
      "Migration connection must use ordelan_migrator on ordelan_local",
    );
  }
}

export async function assertAppliedMigrationsMatch(client, migrations) {
  // Drizzle uses the newest applied timestamp as its cutoff for pending SQL.
  let previousTimestamp = 0;
  for (const [position, { folderMillis }] of migrations.entries()) {
    if (
      !Number.isSafeInteger(folderMillis) ||
      folderMillis <= previousTimestamp
    ) {
      throw new MigrationHistoryMismatchError(
        `Checked-in migration ${position + 1} must have a positive safe integer timestamp newer than the previous migration`,
      );
    }
    previousTimestamp = folderMillis;
  }

  const table = await client.query(
    `SELECT n.nspname AS schema_name, c.relname AS relation_name,
            c.relkind AS relation_kind, c.relpersistence AS persistence
     FROM pg_catalog.pg_class AS c
     JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
     WHERE c.oid = to_regclass('ordelan_meta.migration_journal')`,
  );
  if (table.rows.length === 0) return;
  if (
    table.rows[0]?.schema_name !== "ordelan_meta" ||
    table.rows[0]?.relation_name !== "migration_journal" ||
    table.rows[0]?.relation_kind !== "r" ||
    table.rows[0]?.persistence !== "p"
  ) {
    throw new MigrationHistoryMismatchError(
      "Could not identify the migration journal as an ordinary permanent table",
    );
  }

  const applied = await client.query(
    `SELECT hash, created_at::text AS created_at
     FROM ordelan_meta.migration_journal
     ORDER BY id`,
  );
  if (applied.rows.length > migrations.length) {
    throw new MigrationHistoryMismatchError(
      "The database contains more applied migrations than the checked-in journal",
    );
  }

  for (const [position, row] of applied.rows.entries()) {
    const expected = migrations[position];
    if (
      row.hash !== expected.hash ||
      row.created_at !== String(expected.folderMillis)
    ) {
      throw new MigrationHistoryMismatchError(
        `Applied migration ${position + 1} does not match the checked-in immutable history`,
      );
    }
  }
}

export function parseLocalMigrationUrl(value) {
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
  if (!localHost || !["postgres:", "postgresql:"].includes(parsed.protocol)) {
    throw new Error(
      "DATABASE_MIGRATION_URL must target localhost or a loopback IP",
    );
  }
  if (parsed.search) {
    throw new Error(
      "DATABASE_MIGRATION_URL must not include connection-query options",
    );
  }
  return parsed;
}
