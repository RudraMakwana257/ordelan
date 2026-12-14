# Gate B managed database validation

Preparation for workstreams 0–1 and ARC-03/REL-01, with local T01/T02 evidence and an isolated recovery rehearsal ahead of T20. Official Supabase documentation checked 2026-12-07. Managed checks below are pending. Use only an approved disposable dev project and synthetic data. The [foundation spike](../architecture/technology-decisions.md#revised-foundation-spike), [local migration ADR](../decisions/ADR-004-local-migrations-and-contracts.md), and [recovery runbook](operations-runbooks.md#recovery-across-the-lost-data-interval--mandatory-before-live-pilot) govern the exercise.

## Documented provider behavior

| Endpoint                        | Route and reachability                                                                                      | Connection properties                                                                                                                                                                   |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Direct                          | `db.[PROJECT-REF].supabase.co:5432`. IPv6 by default. The IPv4 add-on (Pro and above) replaces AAAA with A. | A native PostgreSQL session. Supabase recommends it for migrations, dumps, and restore.                                                                                                 |
| Shared Supavisor session        | Dashboard pooler host on `5432`, IPv4 on every plan.                                                        | Retains session state and supports named prepared statements. IPv4 alternative for a persistent process.                                                                                |
| Shared Supavisor transaction    | Dashboard pooler host on `6543`, IPv4 on every plan.                                                        | Returns the backend after each transaction. Named prepared statements and pipelining are unsupported. Do not depend on session-level settings, locks, or listeners across transactions. |
| Dedicated PgBouncer transaction | `db.[PROJECT-REF].supabase.co:6543`, Pro and above. IPv6 by default or IPv4 with the add-on.                | Transaction pooling. The dedicated pooler supports prepared statements, while session affinity remains unavailable.                                                                     |

Shared pooler custom logins use `[ROLE].[PROJECT-REF]`. Record the route and port from **Connect** in the approved dev dashboard. Use TLS with hostname and CA verification for dev checks and verify that the connection fails with incorrect trust configuration. Pooler client limits, pooler backend pool sizes, and the PostgreSQL connection ceiling are separate constraints. Record actual values from the approved compute and database settings and measure open, waiting, and peak connections across all replicas and processes. Include maintenance and reserve emergency admin headroom. [Connections](https://supabase.com/docs/guides/database/connecting-to-postgres) · [Pooling limits](https://supabase.com/docs/guides/database/connecting-to-postgres/pooling-and-limits) · [SSL enforcement](https://supabase.com/docs/guides/platform/ssl-enforcement)

Supabase documents enabling PostGIS in a dedicated schema such as `extensions`. Check both extensions against the target's PostgreSQL version and installed catalog, including the actual schema and versions, as those are target properties. [PostGIS guide](https://supabase.com/docs/guides/database/extensions/postgis) · [Extension management](https://supabase.com/docs/guides/database/extensions)

Scheduled daily backups are documented for Pro (7 days), Team (14 days), and Enterprise (up to 30 days). PITR is a paid add-on on those plans, with 7-, 14-, or 28-day retention options. It replaces scheduled daily backups when enabled. Check the actual earliest/latest recovery points and measure achievable loss and restore time. Daily backups omit custom-role passwords, and database backups include Storage metadata only. Restore to a new project requires a paid plan with physical backups enabled, stays in the source region, and incurs separate project costs. It copies database roles and can restart copied jobs immediately, so use a synthetic source with zero active database jobs, webhooks, or external integrations. [Backups](https://supabase.com/docs/guides/platform/backups) · [Restore to a new project](https://supabase.com/docs/guides/platform/clone-project)

## Local baseline and access

Use the [README local Compose workflow](../../README.md) to start the isolated database and set its local role variables. Run from the repository root.

```sh
pnpm db:migrate
pnpm db:migrate
pnpm test:integration
pnpm contracts:check
pnpm --filter @ordelan/api build
pnpm --filter @ordelan/worker build
ORDELAN_API_PORT=0 pnpm --filter @ordelan/api start
```

Wait for the `api.started` entry from that process. In another terminal, set
`API_URL` to the `url` from that entry before running these checks.

```sh
curl -fsS "${API_URL:?Copy the URL from the api.started log}/health/live"
curl -fsS "${API_URL:?Copy the URL from the api.started log}/health/ready"
# In its own terminal, start the worker and stop it with Ctrl-C:
pnpm --filter @ordelan/worker start
```

Expect a repeatable journal, passing isolated checks, two HTTP 200 responses and worker start/stop events. The readiness probe requires `ordelan_probe` on `ordelan_local`. The worker is a lifecycle shell and opens no PostgreSQL connection. `pnpm db:migrate` accepts only loopback without URL query options and also checks `ordelan_migrator` on `ordelan_local`. Keep that guard intact. Managed HTTP readiness, managed Drizzle migration and real worker queue tests need their corresponding approved implementations before they can count as evidence.

Before executing managed checks, obtain:

1. The approved synthetic dev project, permitted validation host/network path for its endpoint ports, endpoint metadata, and CA. Arrange secure delivery of individual restricted role connections and have an authorized dev operator bootstrap roles/extensions. Use separate API runtime, health probe, worker and migrator logins. The runtime and worker should have grants only on their owned or explicitly granted objects. The migrator owns application schemas and the journal, and has no provider admin privileges. Keep application schemas outside Data API exposure and test `anon` and `authenticated` grants.
2. For recovery, the founder-approved maximum loss per source (bookings, accepted quotations, cash evidence, payment intents/audit and private objects), maximum time to reconciled recovery, required retention, and authorization for an isolated destination and any plan/add-on cost. If unavailable, rehearse logical restore locally and leave the managed backup path and loss limits open. The earlier 24-hour/4-hour values are proposals.

## Managed dev connection checks

From approved dev execution hosts record DNS families, TCP reachability, negotiated TLS, identity and timings per route, role and process. Set host/user/db/port/TLS details in preconfigured libpq service entries named by the variables below. Supply credentials through the approved secret mechanism. Set `sslmode=verify-full` with the approved CA for each service. Keep command tracing disabled and evidence free of connection strings and environment dumps.

```sh
PGSERVICE="$DEV_API_SERVICE" psql -X -w -v ON_ERROR_STOP=1 -c \
  'SELECT current_database(), session_user, current_user, pg_backend_pid();'
PGSERVICE="$DEV_MIGRATOR_SERVICE" psql -X -w -v ON_ERROR_STOP=1 -c \
  "SELECT ssl, version FROM pg_stat_ssl WHERE pid = pg_backend_pid();"
PGSERVICE="$DEV_MIGRATOR_SERVICE" psql -X -w -v ON_ERROR_STOP=1 -c \
  "SHOW max_connections;"
```

Repeat the identity and TLS checks for each dev role and candidate route. Require the approved database and expected backend role, and verify the client TLS leg to the pooler through verified TLS configuration and a failed connection with an incorrect CA. `pg_stat_ssl` reports the PostgreSQL backend leg. Record unreachable endpoints, authentication failures and latency separately. An IPv4-only host without the add-on should use the shared pooler candidates or report no direct route.

### API driver

Run from the repository root once per candidate using approved `DEV_API_*` variables (`DEV_API_URL` has no TLS query parameters), and repeat with the probe login. The script exercises the installed `pg` driver using the readiness pool's connection, statement and query timeouts. It emits only identity-match and timing evidence.

```sh
pnpm --filter @ordelan/api exec node --input-type=module <<'JS'
import { readFileSync } from "node:fs";
import { Pool } from "pg";

const pool = new Pool({
  connectionString: process.env.DEV_API_URL,
  ssl: { ca: readFileSync(process.env.DEV_DB_CA_FILE), rejectUnauthorized: true },
  max: 1,
  connectionTimeoutMillis: 1000,
  statement_timeout: 1000,
  query_timeout: 1200,
});
try {
  const started = performance.now();
  const result = await pool.query(
    "SELECT session_user = $1 AND current_user = $1 AND current_database() = $2 AS matches",
    [process.env.DEV_API_DB_ROLE, process.env.DEV_DB_NAME],
  );
  if (result.rows[0]?.matches !== true) throw new Error();
  console.log(JSON.stringify({ identityMatch: true, elapsedMs: Math.round(performance.now() - started) }));
} catch {
  console.error("Managed dev driver check failed");
  process.exitCode = 1;
} finally {
  await pool.end();
}
JS
```

Require a successful unnamed parameterized query and correct identity. Wrong credentials or trust configuration must fail. On a supported managed API build, repeat health checks with an approved dev connectivity interruption and recovery (live 200 throughout, ready 200 → 503 → 200). Measure timeout behavior, pool saturation and reconnect with the intended instance count. For transaction pooling, verify actual query paths avoid named statements and state between transactions. A one-shot query alone leaves these compatibility checks open.

### Worker and migrator session prerequisites

Within the disposable project, run this in terminal A with `DEV_WORKER_SERVICE` or `DEV_MIGRATOR_SERVICE` assigned to `DEV_SESSION_SERVICE`. After the first statement returns and commits, keep the terminal open. Both statements must use the same backend PID.

```sql
SELECT pg_backend_pid(), pg_advisory_lock(hashtextextended('ordelan:gbm-t08:synthetic', 0));
SELECT pg_backend_pid();
```

In terminal B, with the same service, open a distinct session and run the following. Expect a different PID and `false` while A owns the lock. In A run the matching `pg_advisory_unlock` and expect `true`. Repeat B and expect `true`, then close both sessions to release the synthetic lock. Fail if A loses session affinity or either contender breaks exclusive ownership. Use direct or verified session mode for migration. Transaction mode cannot meet the migration runner's session-level lock contract.

```sh
PGSERVICE="$DEV_SESSION_SERVICE" psql -X -w -v ON_ERROR_STOP=1 -c \
  "SELECT pg_backend_pid(), pg_try_advisory_lock(hashtextextended('ordelan:gbm-t08:synthetic', 0));"
```

When the approved managed runner exists, run twice concurrently against the dev journal, then retry and compare journal counts/versions. Hold its real lock in a second dev session and verify a bounded timeout with no new journal entry. Release and verify success. Test rejection of the runtime identity before any write. When the queue implementation and pinned pg-boss version exist, run the worker against each candidate route with a synthetic job. Record startup, transactional completion, restart with a job in flight, and recovered completion with no duplicate side effects. Confirm any required listener or session affinity with the actual pinned library. The SQL prerequisite and local worker start events do not prove queue compatibility.

## Extensions and role boundaries

Run SQL blocks in `PGSERVICE="$DEV_MIGRATOR_SERVICE" psql -X -w -v ON_ERROR_STOP=1` unless specified. Record both extension rows and versions. The functional block assumes the catalog showed schema `extensions` for both extensions. Use the catalog-confirmed schemas in the session search path if they differ.

```sql
SELECT a.name, a.default_version, e.extversion, n.nspname
FROM pg_available_extensions a
LEFT JOIN pg_extension e ON e.extname = a.name
LEFT JOIN pg_namespace n ON n.oid = e.extnamespace
WHERE a.name IN ('postgis', 'btree_gist')
ORDER BY a.name;

BEGIN;
SET LOCAL search_path = pg_catalog, extensions;
SELECT ST_SRID(ST_SetSRID(ST_MakePoint(0, 0), 4326)) = 4326 AS postgis_ok;
CREATE TABLE ordelan.gbm_t08_slots (
  resource_id integer,
  slot tstzrange,
  EXCLUDE USING gist (resource_id WITH =, slot WITH &&)
);
INSERT INTO ordelan.gbm_t08_slots
VALUES (42, '[2030-01-01 10:00Z,2030-01-01 11:00Z)');
DO $$
BEGIN
  INSERT INTO ordelan.gbm_t08_slots
  VALUES (42, '[2030-01-01 10:30Z,2030-01-01 11:30Z)');
  RAISE EXCEPTION 'Expected overlapping slot rejection';
EXCEPTION WHEN exclusion_violation THEN
  RAISE NOTICE 'Confirmed exclusion_violation (23P01)';
END
$$;
INSERT INTO ordelan.gbm_t08_slots
VALUES (42, '[2030-01-01 11:00Z,2030-01-01 12:00Z)');
ROLLBACK;
```

Require `postgis_ok = true`, exclusion SQLSTATE `23P01`, and a successful adjacent slot. Missing, uninstalled, or inaccessible extensions fail this check. Repeat a representative spatial query as the authorized runtime role with the extension schema qualified.

Create and commit two disposable fixture relations as the dev migrator. Use the approved runtime and worker login names in the psql identifier variables.

```sh
PGSERVICE="$DEV_MIGRATOR_SERVICE" psql -X -w -v ON_ERROR_STOP=1 \
  -v api_role="$DEV_API_DB_ROLE" -v worker_role="$DEV_WORKER_DB_ROLE" <<'SQL'
BEGIN;
CREATE TABLE ordelan.gbm_t08_api_fixture (id integer PRIMARY KEY);
CREATE TABLE ordelan.gbm_t08_job_fixture (id integer PRIMARY KEY);
INSERT INTO ordelan.gbm_t08_api_fixture VALUES (42);
INSERT INTO ordelan.gbm_t08_job_fixture VALUES (42);
GRANT SELECT ON ordelan.gbm_t08_api_fixture TO :"api_role";
GRANT SELECT ON ordelan.gbm_t08_job_fixture TO :"worker_role";
COMMIT;
SQL
```

Use direct or verified session services for the following. Run each independently and record its SQLSTATE.

```sh
PGSERVICE="$DEV_API_SERVICE" psql -X -w -v ON_ERROR_STOP=1 -c \
  'SELECT id FROM ordelan.gbm_t08_api_fixture WHERE id = 42;'
PGSERVICE="$DEV_WORKER_SERVICE" psql -X -w -v ON_ERROR_STOP=1 -c \
  'SELECT id FROM ordelan.gbm_t08_job_fixture WHERE id = 42;'
PGSERVICE="$DEV_API_SERVICE" psql -X -w -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -c \
  'BEGIN; CREATE TABLE ordelan.gbm_t08_denied (id integer); ROLLBACK;'
PGSERVICE="$DEV_PROBE_SERVICE" psql -X -w -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -c \
  'SELECT id FROM ordelan.gbm_t08_api_fixture;'
```

Require `42` for the first two commands and `42501` for the last two. Repeat the denied DDL and migration journal reads with runtime, worker and probe services once the dev journal exists. Probe `SELECT 1` must succeed. Cross-read the other role's fixture and attempt an ungranted INSERT inside a rollback transaction. Expect `42501` in each case. As migrator, check that `anon` and `authenticated` have neither schema access nor effective SELECT, INSERT, UPDATE or DELETE privileges on these fixtures, using `has_schema_privilege` and `has_table_privilege` for each privilege separately. Verify the restricted identities have no superuser, role creation, or bypass-RLS grants. Record role/operation/outcome, then remove fixtures as their owner after evidence and restore checks are captured.

## Isolated recovery rehearsal

1. In the synthetic dev source, commit API fixture row `42` and record the UTC watermark with `SELECT clock_timestamp();`. Select an approved backup or PITR point containing that row. For a logical drill, capture and timestamp the snapshot here using `PGSERVICE="$DEV_DUMP_SERVICE" pg_dump --format=custom --schema=ordelan --schema=ordelan_meta --file="$DEV_DUMP_FILE"` with approved compatible client tools. After the selected restore point or successful dump, commit synthetic row `43` as owner and record its timestamp separately. Keep dispatch, outbox, database cron and outbound integrations disabled throughout both environments.
2. For the provider drill, use **Database → Backups → Restore to a New Project** with authorization and select the recorded backup or PITR point. For a logical drill, bootstrap roles and extensions on a separate disposable target and leave the application schemas absent. Set `DEV_RESTORE_SERVICE` to the target migrator login with CREATE on the target database so it can create and own the application schemas and migration journal. Run `pg_restore --dbname="service=$DEV_RESTORE_SERVICE" --exit-on-error --no-owner --no-acl "$DEV_DUMP_FILE"` and apply reviewed role grants separately. Record restore start, selected watermark, completion time, and target identity for either route. A logical drill measures that route only.
3. Connect via the isolated target service and run `SELECT id FROM ordelan.gbm_t08_api_fixture ORDER BY id;`. Require only `42`. Run the ownership queries below and require both schemas and the journal to be present and owned by the target migrator. Compare database versions, extension schema/versions, migration journal versions/counts, fixture counts, expected grants and denied operations. Validate fresh target-only role credentials and that restored application services use the target. Check referenced synthetic private objects against independently recovered bytes and checksums when Storage is in scope. Missing objects, incorrect ownership, missing grants or unexpectedly present row `43` fail the rehearsal for that restore point.

   ```sql
   SELECT nspname, pg_get_userbyid(nspowner) AS owner
   FROM pg_namespace
   WHERE nspname IN ('ordelan', 'ordelan_meta');

   SELECT c.relname, pg_get_userbyid(c.relowner) AS owner
   FROM pg_class c
   JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'ordelan_meta' AND c.relname = 'migration_journal';
   ```

4. Record recovered-through and missing-interval UTC watermarks, database availability time and time to reconciled operation. For eventual T20, reconcile synthetic booking, cash, approved quote, payment and outbox effects to their independent evidence before resuming workers. Include absence of duplicate external effects and reapply revocations/deletions. Compare measured source-specific loss and time with founder-approved limits. Escalate any gap and leave live acceptance open.

### Reapply and verify the permissions for the restored revision

A logical archive restored with `--no-acl` does not replay table grants. A matching migration journal is not proof that those grants came back, and rerunning the migration command does not replay grants from journaled migrations. Use the journal and the exact source revision to review each applicable schema and table grant before resuming any services. The [December 7 local rehearsal](gate-b-local-restore-evidence.md) covered only the baseline and identity migrations; its grant block alone does not restore access added by later migrations.

For a disposable **local** restore containing migrations `0002_outbox_events` and `0003_consumed_events`, restore the reviewed API grant from `0002` as the target table owner: `GRANT INSERT ON TABLE ordelan.outbox_events TO ordelan_runtime;`. Do not grant the API runtime SELECT, UPDATE, or DELETE on the outbox, or any access to consumer receipts. As part of the target check:

- Through the target runtime connection, insert one schema-valid synthetic outbox event in a transaction and roll it back. Through the target owner connection, verify the event was not persisted.
- In separate transactions, require SQLSTATE `42501` for runtime SELECT, UPDATE and DELETE on the outbox and for runtime SELECT and INSERT on consumer receipts. Require `42501` for a probe read on either table. Keep the existing identity and migration-journal checks.
- For managed restores, validate the actual restricted runtime, worker and probe identities and their approved grant matrix independently; do not substitute the local role setup or add broad grants to make a smoke check pass. Keep relay and external dispatch disabled until the isolated target passes and reconciliation is complete.

For each managed result record date, tested commit, client/server and extension versions, endpoint mode, role purpose, commands with environment variable names, expected and observed SQLSTATE or HTTP status, timing, and evidence location. Keep capability claims tied to the route, plan, and environment actually tested.
