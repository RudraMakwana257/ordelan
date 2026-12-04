import { isIP } from "node:net";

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
