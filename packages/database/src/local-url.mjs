import { isIP } from "node:net";

export class MigrationHistoryMismatchError extends Error {
  constructor(message) {
    super(message);
    this.name = "MigrationHistoryMismatchError";
  }
}

export async function assertAppliedMigrationsMatch(client, migrations) {
  const table = await client.query(
    "SELECT to_regclass('ordelan_meta.migration_journal')::text AS journal",
  );
  if (table.rows[0]?.journal === null) return;
  if (table.rows[0]?.journal !== "ordelan_meta.migration_journal") {
    throw new MigrationHistoryMismatchError(
      "Could not identify the migration journal",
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
