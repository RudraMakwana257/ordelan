# ADR-004 — local migration roles and generated health contract

Date: 2026-12-04. Status: implemented for isolated local/CI PostgreSQL only. Managed/staging provider validation is pending. No production or provider access is authorized.

## Decision

- Use `drizzle-orm` 0.45.4 with the PostgreSQL migrator and committed SQL in `packages/database/migrations/`. Do not install Drizzle Kit; this workspace needs no schema generator/CLI and its transitive package set was not accepted in T01 preflight.
- Store Drizzle's append-only journal in `ordelan_meta.migration_journal`; application objects belong in `ordelan`. The restricted `ordelan_migrator` owns both schemas. It receives database CONNECT and CREATE (needed by Drizzle to ensure its journal schema exists), not database creation or superuser rights.
- `ordelan_runtime` receives CONNECT and USAGE on `ordelan`; each feature migration must explicitly grant the required operations on its named objects. It has no migration-schema usage or DDL rights. PUBLIC receives neither schema usage nor object grants. `ordelan_probe` remains health-only and retains its prior database restrictions.
- `DATABASE_MIGRATION_URL`, `DATABASE_URL`, and existing `PG*` probe variables identify different roles. Before connecting, the runner accepts only `localhost` or a literal loopback IP. It then verifies `session_user=ordelan_migrator` and `current_database=ordelan_local`.
- Each runner uses one dedicated PostgreSQL client session. It acquires a shared database-scoped advisory lock before calling Drizzle, keeps the lock through journal read and migration execution, then unlocks and closes the session. This serializes concurrent processes that use the shared runner protocol. The migration directory URL is converted with `fileURLToPath` for valid paths containing spaces.
- Generate OpenAPI from Nest Swagger metadata for only GET `/health/live` and `/health/ready`, with the existing 200 payloads and stable readiness 503 shape. Generate the client declarations from that checked-in JSON using openapi-typescript. Generation/check commands are deterministic and do not change routes or runtime behavior.
- Enforce UI → generated API client and generated-client → OpenAPI-only boundaries with an ESLint AST rule and `pnpm boundaries:check` over only the owned app/client source roots. The parser checks static, side-effect, dynamic, constant-template, CommonJS, TypeScript import-type and resolved relative references; non-static dynamic imports fail closed. Dependency names in comments and strings are ignored. `node_modules`, build output and cache directories are excluded.

## Dependency evidence

The repository keeps TypeScript 6.0.3 for the main workspace and pins TypeScript 5.9.3 only in `@ordelan/api-client`, the CLI workspace that owns openapi-typescript 7.13.0. Registry metadata reports openapi-typescript's TypeScript peer as `^5.x`; the lockfile resolves it to 5.9.3, avoiding the previous peer mismatch. The compiler is Apache-2.0 and supports Node `>=14.17`. Drizzle ORM 0.45.4 is Apache-2.0; Nest Swagger 12.1.3 is MIT and peers with Nest core/common `^12.0.0`, TypeScript `^5.5.0 || ^6.0.0`, and the already pinned reflect-metadata range; `pg` 8.18.0 is MIT and already used by the API. Registry metadata returned no deprecation notice for these selected versions. Frozen install and peer checks passed; both OpenAPI and client generation were run twice with byte-identical results, and the checked artifacts pass `pnpm contracts:check`.

No CLI package is added for Drizzle. The schema migration is SQL, and the ORM migrator reads the standard committed Drizzle journal. Later migrations must be append-only, additive and reviewed; merged files are immutable. A failed migration stops the rollout; keep the compatible application running and repair with a reviewed forward migration, not destructive rollback.

The repository's `pnpm audit --audit-level high` gate passes. The unrestricted audit reports two moderate `minimatch` advisories (GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4) through the existing Expo fingerprint and TypeScript ESLint dependency trees; they are below the configured CI severity threshold and are not introduced by these selected direct dependencies. Track resolution through the dependency maintenance task rather than widening this database/contract slice.

pnpm's frozen install also reported an unapproved `@scarf/scarf` lifecycle script. Its telemetry is not required here, so the workspace explicitly denies that build script instead of granting a new dependency install-time execution.

## Provisioning and recovery

Fresh Compose volumes provision four isolated local logins and schemas in one transaction, so interruption rolls back role/schema/grant setup and keeps the database health check from succeeding with partial provisioning. Compose does not replay init SQL for an existing T01 volume; README provides an atomic retained-volume repair and a verification query for schema owners and runtime schema usage before migration. Keep the original admin/probe credentials for the retained volume. Lost credentials for a disposable local DB can be handled by deleting only that local Compose volume, with an explicit data-loss warning.

CI uses a fresh isolated PostgreSQL 17/PostGIS Compose project and synthetic fixtures. It starts two migrations concurrently and then runs the migration again; it verifies a single journal entry, role/schema/journal ownership and object-level grants, checks denied runtime DDL/journal access and denied public-schema DDL, rejects a remote migration URL before connect, records extension versions, and exercises readiness 200 and the synthetic 503 path. Local validation also ran the copied migration workspace from a path containing spaces. This is lab-only evidence; it does not validate the selected managed provider's connection modes, privileges, extension versions, backup/recovery capability, or staging migration procedure. Those remain Gate B/T02 work before managed integration and T03 remain open.

## Consequences and rollback

The API currently continues to use the dedicated probe connection for readiness. Business repositories are not present and do not start using the runtime role until an assigned feature adds them. The journal schema is isolated from application grants. No business tables, sessions, outbox, payment/provider integrations, or network services are introduced.

Application rollback is compatible with this empty baseline. Once later migrations add data, rollback must use a compatible previous binary and a reviewed forward repair; never drop schema/data to roll back. Stop local migration on error and preserve the journal for diagnosis. No migration has been applied to a shared, managed, or production database.
