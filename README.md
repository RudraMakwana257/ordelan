# Ordelan

Local development foundation for the Ordelan pilot. The workspace has separate API, worker, customer, partner, public web and admin processes.

The founder-approved lean pilot plan and working brand are documented in
[ADR-001](docs/decisions/ADR-001-lean-pilot.md) and
[ADR-002](docs/decisions/ADR-002-brand-and-domain.md). See
[START_HERE.md](START_HERE.md), the [project specification](docs/project.md),
[delivery plan](docs/plan.md), [requirements traceability](docs/requirements-traceability.md),
and [acceptance matrix](docs/testing/acceptance-matrix.md) for the delivery sequence
and evidence requirements. Engineering rules are in [AGENTS.md](AGENTS.md),
[CLAUDE.md](CLAUDE.md), and `rules/`.

## Prerequisites

Use Node from `.node-version`, pnpm from `package.json`, and Docker with Compose v2.23.1 or newer (`configs.content` support). The pinned PostgreSQL image targets Linux x86-64. An ARM host needs an x86-64 emulation-capable Docker setup.

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
```

## Local database

In a shell at the repository root, generate local-only credentials. Save them outside Git if you want to reuse a database across shell sessions. Compose applies these passwords on first initialization of the local Docker volume.

```sh
export ORDELAN_LOCAL_DB_ADMIN_PASSWORD="$(openssl rand -hex 24)"
export ORDELAN_LOCAL_DB_APP_PASSWORD="$(openssl rand -hex 24)"
export ORDELAN_LOCAL_DB_MIGRATOR_PASSWORD="$(openssl rand -hex 24)"
export ORDELAN_LOCAL_DB_RUNTIME_PASSWORD="$(openssl rand -hex 24)"
export PGHOST=127.0.0.1 PGPORT=55432 PGDATABASE=ordelan_local PGUSER=ordelan_probe
export PGPASSWORD="$ORDELAN_LOCAL_DB_APP_PASSWORD"

docker compose -f infrastructure/compose.yml up -d --wait
export DATABASE_MIGRATION_URL="postgresql://ordelan_migrator:${ORDELAN_LOCAL_DB_MIGRATOR_PASSWORD}@127.0.0.1:55432/ordelan_local"
export DATABASE_URL="postgresql://ordelan_runtime:${ORDELAN_LOCAL_DB_RUNTIME_PASSWORD}@127.0.0.1:55432/ordelan_local"
pnpm db:migrate
docker compose -f infrastructure/compose.yml exec -T db \
  psql -U ordelan_bootstrap -d ordelan_local \
  -c 'SHOW server_version' \
  -c "SELECT extname, extversion FROM pg_extension WHERE extname IN ('postgis', 'btree_gist') ORDER BY extname"
```

The Compose healthcheck connects to the `db` service over TCP and authenticates
as the health-only `ordelan_probe`. `ordelan_migrator` owns the application and
migration schemas; `ordelan_runtime` has application-schema usage and receives
object grants only when a reviewed migration names them. It cannot create
schemas, run DDL, or read the migration journal. Keep the admin, probe, runtime
and migration URLs in separate shells/processes. A retained volume keeps the
passwords and role setup from its first initialization. If Compose reports an
unhealthy database after changing the password variables, restore the original
`ORDELAN_LOCAL_DB_ADMIN_PASSWORD` and `ORDELAN_LOCAL_DB_APP_PASSWORD`, set
`PGPASSWORD` from the original probe password, and rerun
`docker compose -f infrastructure/compose.yml up -d --wait`. Restart any
running API process with the restored `PGPASSWORD`.

Use `docker compose -f infrastructure/compose.yml down` to stop the service and
retain its data. If the original credentials are unavailable and the isolated
database is disposable, explicitly run
`docker compose -f infrastructure/compose.yml down -v` before initializing
with fresh local credentials. This reset deletes all data in the local volume.
After initialization, export `PGPASSWORD="$ORDELAN_LOCAL_DB_APP_PASSWORD"` in
the API startup shell and restart any running API process so it uses the fresh
probe password.

New local volumes revoke public database access to `postgres` and
`template1`. The probe can connect to `ordelan_local`; PostgreSQL disables
connections to `template0` by default. The integration suite uses the local
bootstrap login to create `ordelan_readiness_fixture`, grant the probe access
only to that fixture, and drop it after the wrong-database readiness test.

### Optional local worker login

To opt in on a fresh local volume, generate a separate password before starting
Compose. Keep the variable unset to use the four-password setup.

```sh
export ORDELAN_LOCAL_DB_WORKER_PASSWORD="$(openssl rand -hex 24)"
docker compose -f infrastructure/compose.yml up -d --wait
PGPASSWORD="$ORDELAN_LOCAL_DB_WORKER_PASSWORD" \
  psql -X -w -h 127.0.0.1 -p "${ORDELAN_LOCAL_DB_HOST_PORT:-55432}" \
  -U ordelan_worker -d ordelan_local \
  -c 'SELECT current_database(), session_user, 1 AS ready'
```

Expect `ordelan_local | ordelan_worker | 1`. The login receives only database
CONNECT on `ordelan_local`. Worker table access and queue wiring are separate.
An existing volume needs the repair command below with the worker variable
exported. Keep the generated password for later connections and repairs.

Compose bootstrap scripts run only for a fresh data volume. For an existing
T01 volume, keep the original bootstrap password and set the probe, migrator,
and runtime password variables to local-only values. The bootstrap login can
run inside the container even while the probe login is missing and the health
check is failing. Run the same idempotent repair after an interrupted first
bootstrap or when the probe, migrator, or runtime login, either required
extension, or local grants are absent:

```sh
docker compose -f infrastructure/compose.yml exec -T \
  -e ORDELAN_LOCAL_DB_APP_PASSWORD \
  -e ORDELAN_LOCAL_DB_MIGRATOR_PASSWORD \
  -e ORDELAN_LOCAL_DB_RUNTIME_PASSWORD \
  -e ORDELAN_LOCAL_DB_WORKER_PASSWORD db \
  psql -X -v ON_ERROR_STOP=1 -U ordelan_bootstrap -d ordelan_local \
  < packages/database/scripts/repair-local.sql
docker compose -f infrastructure/compose.yml up -d --wait
```

The repair transaction recreates or refreshes the probe, migrator and runtime
logins, enables PostGIS and `btree_gist`, reapplies database and schema grants,
and revokes database `TEMPORARY` from `PUBLIC`. With a nonempty
`ORDELAN_LOCAL_DB_WORKER_PASSWORD`, it also provisions the connection-only
worker login or refreshes its password. Repair rejects a reused role password
and refuses to refresh an existing worker role with unrelated privileges.
Application tables and rows are preserved. Verify extensions, schema owners, runtime grants, and the denied
temporary-table privilege before migrating:

```sh
docker compose -f infrastructure/compose.yml exec -T db \
  psql -X -v ON_ERROR_STOP=1 -U ordelan_bootstrap -d ordelan_local \
  -c "SELECT extname, extversion FROM pg_extension WHERE extname IN ('postgis', 'btree_gist') ORDER BY extname" \
  -c "SELECT n.nspname, pg_get_userbyid(n.nspowner) AS owner, has_schema_privilege('ordelan_runtime', n.oid, 'USAGE') AS runtime_usage FROM pg_namespace n WHERE n.nspname IN ('ordelan', 'ordelan_meta') ORDER BY n.nspname" \
  -c "SELECT tableowner FROM pg_tables WHERE schemaname = 'ordelan_meta' AND tablename = 'migration_journal'" \
  -c "SELECT has_database_privilege('ordelan_runtime', current_database(), 'TEMP') AS runtime_temp"
```

Expected schema rows are `ordelan | ordelan_migrator | true` and
`ordelan_meta | ordelan_migrator | false`; `runtime_temp` must be `false`, and
both extensions must be listed. Before the first successful migration, no
migration journal table is expected, so the `tableowner` query may return no
rows. If it returns a row, its owner must be `ordelan_migrator`. Export the two
URLs shown above and run `pnpm db:migrate` once. After it succeeds, verify that
`ordelan_meta.migration_journal` is owned by `ordelan_migrator`, then run
`pnpm db:migrate` again to verify the retained journal. Set `PGPASSWORD` to the
refreshed probe password and restart any running API process so readiness uses
that login.

`pnpm contracts:generate` rebuilds the API, generates
`packages/contracts/openapi.json` from Nest route metadata, then generates
`packages/api-client/src/schema.d.ts` from that artifact. `pnpm contracts:check`
checks both outputs without rewriting them. The contract contains only the two
health GET routes. The client package contains generated types, not a database
or server dependency.

The migration runner accepts only `localhost` or a literal loopback IP in
`DATABASE_MIGRATION_URL`, and rejects connection-query options so the PostgreSQL
parser cannot replace the validated host. It checks the connected role/database
and holds a database advisory lock on its dedicated session across journal
inspection and migration execution. Lock acquisition waits at most five seconds
and reports a distinct contention timeout; the timeout setting is reset before
migration SQL runs. Simultaneous invocations serialize before reading the
journal.

A session holding the migration advisory lock can still cause a bounded
contention failure, even while database readiness is healthy. Before retrying,
check for an active migration or another authorized lock holder:

```sh
docker compose -f infrastructure/compose.yml exec -T db \
  psql -X -v ON_ERROR_STOP=1 -U ordelan_bootstrap -d ordelan_local \
  -c "SELECT a.pid, a.usename, a.application_name, a.state, a.query_start, a.query FROM pg_locks l JOIN pg_stat_activity a USING (pid) WHERE l.locktype = 'advisory' AND l.database = (SELECT oid FROM pg_database WHERE datname = 'ordelan_local') AND l.granted ORDER BY a.query_start"
```

Let an authorized migration finish before retrying. Do not unlock or terminate
a session that is running a legitimate migration. If a holder is not
recognizable, identify its owner and resolve that session before retrying; do
not override a legitimate migration.

PostgreSQL runs the bootstrap script only on first initialization. To apply
the default database restrictions to an existing local volume while preserving
its data, use the original Compose credentials and run:

```sh
docker compose -f infrastructure/compose.yml exec -T db \
  psql -X -v ON_ERROR_STOP=1 -U ordelan_bootstrap -d ordelan_local \
  -c 'REVOKE CONNECT ON DATABASE postgres, template1 FROM PUBLIC'
```

## Run the shells

In the shell with the exported database variables, run the workspace dev
command. Turbo builds the API and worker first, starts all six processes,
and passes the PostgreSQL connection variables to the API task. The API and
worker recompile and restart when their TypeScript source changes.

```sh
pnpm dev
```

For a single app, use `pnpm dev --filter=@ordelan/<app>` from the workspace
root. Use a separate terminal for a second app.

| Surface         | Local entry point                                                         |
| --------------- | ------------------------------------------------------------------------- |
| API             | `http://127.0.0.1:3002/health/live`, `http://127.0.0.1:3002/health/ready` |
| Worker          | `http://127.0.0.1:3003/health/live`                                       |
| Public web      | `http://127.0.0.1:3000/`                                                  |
| Admin web       | `http://127.0.0.1:3001/`                                                  |
| Customer mobile | Expo Metro on port 8081                                                   |
| Partner mobile  | Expo Metro on port 8082                                                   |

Set `ORDELAN_API_PORT` to override port 3002 for a local API process. Use `0`
for an ephemeral port in isolated smoke tests and read the bound URL from the
`api.started` log entry. The API listener binds only to `127.0.0.1`.

Use an Android emulator with an Expo Go runtime compatible with SDK 58. Connect each Metro port with `adb reverse tcp:8081 tcp:8081` and `adb reverse tcp:8082 tcp:8082`. Open each development project from Expo CLI in its own terminal. `pnpm build` exports Android and iOS JavaScript bundles for both projects. These exports do not build installable apps or verify native behavior. Use the [installed-device Safety Help checks](docs/testing/mobile-safety-device-checks.md) for native and offline evidence.

## Checks

| Command                 | Scope                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------ |
| `pnpm lint`             | ESLint on workspace source and API tests                                                   |
| `pnpm typecheck`        | Strict TypeScript across all six apps                                                      |
| `pnpm format:check`     | Formatting on foundation files                                                             |
| `pnpm test`             | API liveness and controlled readiness failure                                              |
| `pnpm test:integration` | PostgreSQL version and extensions plus API readiness, using the local database setup above |
| `pnpm build`            | Backend compilation, Next builds, and Android/iOS bundle exports                           |
| `pnpm contracts:check`  | OpenAPI route artifact and generated SDK drift check                                       |
| `pnpm boundaries:check` | UI/server/database and generated SDK dependency boundaries                                 |

The worker's loopback health endpoint reports process liveness. The worker logs
its listening port at startup and closes the listener on shutdown. Set
`ORDELAN_WORKER_HEALTH_PORT` to choose another local port, or set it to `0` for
an ephemeral port. The worker still needs a job-store connection before it can
report queue readiness.

See [ADR-003](docs/decisions/ADR-003-foundation-stack-and-preview.md) for the local stack and [ADR-004](docs/decisions/ADR-004-local-migrations-and-contracts.md) for migrations, role grants, contract generation and pending Gate B evidence.
