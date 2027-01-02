import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import process from "node:process";
import { test } from "node:test";

test("migration reports its primary error alongside cleanup failures", async (t) => {
  const originalUrl = process.env.DATABASE_MIGRATION_URL;
  process.env.DATABASE_MIGRATION_URL = "synthetic-migration-fixture";
  t.after(() => {
    if (originalUrl === undefined) delete process.env.DATABASE_MIGRATION_URL;
    else process.env.DATABASE_MIGRATION_URL = originalUrl;
  });

  const migration = new Error("synthetic migration failure");
  const unlock = new Error("synthetic unlock failure");
  const close = new Error("synthetic connection close failure");
  const calls = [];
  globalThis.ordelanMigrationFixture = { calls, migration, unlock, close };
  t.after(() => delete globalThis.ordelanMigrationFixture);
  const modules = {
    "drizzle-orm/node-postgres": "export const drizzle = (client) => client;",
    "drizzle-orm/node-postgres/migrator":
      "export const migrate = () => { throw globalThis.ordelanMigrationFixture.migration; };",
    "drizzle-orm/migrator": "export const readMigrationFiles = () => [];",
    "./local-url.mjs": `
      export const parseLocalMigrationUrl = () => ({ href: "synthetic" });
      export const assertLocalMigrationIdentity = () => {};
      export const assertAppliedMigrationsMatch = () => {};
    `,
    pg: `
      export default { Client: class {
        async connect() {}
        async query(sql) {
          if (sql.includes("pg_advisory_unlock")) {
            globalThis.ordelanMigrationFixture.calls.push("unlock");
            throw globalThis.ordelanMigrationFixture.unlock;
          }
        }
        async end() {
          globalThis.ordelanMigrationFixture.calls.push("close");
          throw globalThis.ordelanMigrationFixture.close;
        }
      } };
    `,
  };
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (
        context.parentURL?.includes("/src/migrate.mjs") &&
        Object.hasOwn(modules, specifier)
      ) {
        const url =
          "data:text/javascript," + encodeURIComponent(modules[specifier]);
        return next(url, context);
      }
      return next(specifier, context);
    },
  });
  t.after(() => hooks.deregister());

  await assert.rejects(import("../src/migrate.mjs"), (error) => {
    assert.ok(error instanceof AggregateError);
    assert.equal(error.cause, migration);
    assert.deepEqual(error.errors, [migration, unlock, close]);
    return true;
  });
  assert.deepEqual(calls, ["unlock", "close"]);
});
