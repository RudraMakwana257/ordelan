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

In a shell at the repository root, generate local-only credentials. Save them outside Git if you want to reuse a database across shell sessions. The two passwords are applied on first initialization of the local Docker volume.

```sh
export ORDELAN_LOCAL_DB_ADMIN_PASSWORD="$(openssl rand -hex 24)"
export ORDELAN_LOCAL_DB_APP_PASSWORD="$(openssl rand -hex 24)"
export PGHOST=127.0.0.1 PGPORT=55432 PGDATABASE=ordelan_local PGUSER=ordelan_probe
export PGPASSWORD="$ORDELAN_LOCAL_DB_APP_PASSWORD"

docker compose -f infrastructure/compose.yml up -d --wait
docker compose -f infrastructure/compose.yml exec -T db \
  psql -U ordelan_bootstrap -d ordelan_local \
  -c 'SHOW server_version' \
  -c "SELECT extname, extversion FROM pg_extension WHERE extname IN ('postgis', 'btree_gist') ORDER BY extname"
```

The Compose healthcheck connects to the `db` service over TCP and authenticates
as `ordelan_probe`. A retained
volume keeps the passwords from its first initialization. If Compose reports an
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
| Worker          | Standard output records startup and SIGTERM shutdown                      |
| Public web      | `http://127.0.0.1:3000/`                                                  |
| Admin web       | `http://127.0.0.1:3001/`                                                  |
| Customer mobile | Expo Metro on port 8081                                                   |
| Partner mobile  | Expo Metro on port 8082                                                   |

Use an Android emulator with an Expo Go runtime compatible with SDK 58. Connect each Metro port with `adb reverse tcp:8081 tcp:8081` and `adb reverse tcp:8082 tcp:8082`. Open each development project from Expo CLI in its own terminal. `pnpm build` exports Android bundles for both projects. The exports require a compatible native runtime to execute.

## Checks

| Command                 | Scope                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------ |
| `pnpm lint`             | ESLint on workspace source and API tests                                                   |
| `pnpm typecheck`        | Strict TypeScript across all six apps                                                      |
| `pnpm format:check`     | Formatting on foundation files                                                             |
| `pnpm test`             | API liveness and controlled readiness failure                                              |
| `pnpm test:integration` | PostgreSQL version and extensions plus API readiness, using the local database setup above |
| `pnpm build`            | Backend compilation, Next builds, and Android bundle exports                               |
| `pnpm contracts:check`  | Pending canonical OpenAPI and generated SDK in T02                                         |
| `pnpm boundaries:check` | Pending shared packages and business module interfaces                                     |

The worker shell maintains a process and handles shutdown. It will connect to the job store when the queue and its lifecycle are implemented.

See [ADR-003](docs/decisions/ADR-003-foundation-stack-and-preview.md) for the local stack and pending Gate B evidence.
