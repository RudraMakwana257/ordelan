# Gate B local PostgreSQL logical restore evidence

GBM-T09 exercised the [isolated logical restore recipe](gate-b-managed-database-validation.md#isolated-recovery-rehearsal) on main at `faa9db214373b1000b8f0fbd639ada2ee8b33612`. This is local evidence for REL-01 and T02, with the database restore step rehearsed ahead of REL-02/T20. Managed restore, PITR, lost-interval reconciliation, and T20 remain open.

The two Compose projects used separate containers, volumes, networks, and freshly generated role passwords. Both used the repository-pinned PostgreSQL/PostGIS image. Only the database service was started. The target bootstrap creates both schemas by default, so the target migrator removed those still-empty schemas using `RESTRICT` before restore. The archive excluded ownership and ACL replay. The migrator created and owned the restored objects, then explicitly reapplied the runtime schema grant, the reviewed identity-table ACLs from migration `0001_identity_roles.sql`, and the synthetic fixture's read grant.

## Observed evidence

| Component                                          | Source and target                               |
| -------------------------------------------------- | ----------------------------------------------- |
| PostgreSQL server, `psql`, `pg_dump`, `pg_restore` | 17.11 (Debian 17.11-1.pgdg13+2)                 |
| Extensions                                         | `public.postgis` 3.6.4, `public.btree_gist` 1.7 |
| Docker client and engine, Compose                  | 29.10.1, v5.8.1                                 |
| Node, pnpm                                         | v24.23.0, 12.26.0                               |

| Event                                   | UTC (2026-12-07) |
| --------------------------------------- | ---------------- |
| Pre-snapshot commit observed, row `42`  | 15:22:32.483109  |
| Dump started                            | 15:22:33.639775  |
| Dump completed                          | 15:22:41.232422  |
| Post-snapshot commit observed, row `43` | 15:22:41.982422  |
| Restore started                         | 15:22:42.584392  |
| Archive restore completed               | 15:22:44.555257  |
| Grants applied                          | 15:22:45.413926  |
| Verification completed                  | 15:22:58.880943  |

The dump timestamps bracket the snapshot. There were no fixture writes during that interval. The local archive restore took approximately 1.97 seconds, with grants in place 2.83 seconds after restore began.

- The source returned `42, 43`. The target runtime returned `42` alone and could read the empty `ordelan.users` table. The target migrator read private row `44`. The target probe returned `1` from `SELECT 1`.
- The source and target journal outputs matched with two entries. Both schemas and `ordelan_meta.migration_journal` were owned by `ordelan_migrator`. The target migrator, runtime and probe had no superuser, role creation, database creation, replication, or bypass-RLS flags.
- SQLSTATE `42501` was returned for runtime INSERT, UPDATE, DELETE, CREATE TABLE and private fixture SELECT, probe SELECT on both fixtures, and journal SELECT by both the runtime and probe.
- Cleanup removed the two rehearsal volumes, containers, networks, and temporary dump directory. The before and after inventories matched for pre-existing volumes and containers, including the normal local volume.

The matching journal rows are shown as `id|hash|created_at`.

```text
1|9466f68cf6ae30c7f508fc0df971e95764d2f04b105f6741be78e0ab3ff66c12|1796428800000
2|b1ca489dfc2c9d4eda41ac52a184029c6e19c25574ac3bdab76e5767bbee9fcb|1796601600000
```

## Commands executed

The rehearsal ran from the repository root with `bash /tmp/gbm-t09-rehearse.sh > /tmp/gbm-t09-results.txt 2>&1` and exited successfully. The script below includes the preflight and cleanup corrections recorded after the run.

```bash
set -euo pipefail
umask 077
src=ordelan-gbm-t09-src
dst=ordelan-gbm-t09-dst
work=$(mktemp -d)
dc() {
  local project=$1
  shift
  docker compose -f infrastructure/compose.yml -p "$project" "$@"
}
docker volume ls --format '{{.Name}}' | sort > "$work/volumes-before"
docker ps -aq --no-trunc | sort > "$work/containers-before"
for project in "$src" "$dst"; do
  test -z "$(docker ps -aq --filter "label=com.docker.compose.project=$project")"
  test -z "$(docker volume ls -q --filter "label=com.docker.compose.project=$project")"
  test -z "$(docker network ls -q --filter "label=com.docker.compose.project=$project")"
  if rg -Fxq "${project}_local-db" "$work/volumes-before"; then
    printf 'Refusing to reuse existing volume %s\n' "${project}_local-db" >&2
    rm -r -- "$work"
    exit 1
  else
    search_status=$?
    if [ "$search_status" -ne 1 ]; then
      printf 'Unable to check volume inventory (rg exited %s)\n' "$search_status" >&2
      rm -r -- "$work"
      exit "$search_status"
    fi
  fi
done
for role in ADMIN APP MIGRATOR RUNTIME; do
  export "ORDELAN_LOCAL_DB_${role}_PASSWORD=$(openssl rand -hex 24)"
done
cleanup() {
  local rehearsal_status=$? cleanup_failed=0 project networks
  dc "$src" down -v || cleanup_failed=1
  ORDELAN_LOCAL_DB_HOST_PORT=55439 dc "$dst" down -v || cleanup_failed=1
  docker volume ls --format '{{.Name}}' | sort > "$work/volumes-after" || cleanup_failed=1
  docker ps -aq --no-trunc | sort > "$work/containers-after" || cleanup_failed=1
  diff -u "$work/volumes-before" "$work/volumes-after" || cleanup_failed=1
  diff -u "$work/containers-before" "$work/containers-after" || cleanup_failed=1
  for project in "$src" "$dst"; do
    networks=$(docker network ls -q --filter "label=com.docker.compose.project=$project") || cleanup_failed=1
    test -z "$networks" || cleanup_failed=1
  done
  rm -r -- "$work" || cleanup_failed=1
  test ! -e "$work" || cleanup_failed=1
  if [ "$cleanup_failed" -ne 0 ]; then
    printf 'Rehearsal cleanup failed (rehearsal exit status %s)\n' "$rehearsal_status" >&2
    exit 1
  fi
  echo 'Cleanup verified: original volumes and containers match, rehearsal networks and temporary files removed.'
  exit "$rehearsal_status"
}
trap cleanup EXIT

export ORDELAN_LOCAL_DB_HOST_PORT=55438
dc "$src" up -d --wait --pull never db
DATABASE_MIGRATION_URL="postgresql://ordelan_migrator:${ORDELAN_LOCAL_DB_MIGRATOR_PASSWORD}@127.0.0.1:55438/ordelan_local" pnpm db:migrate
(
  for role in ADMIN APP MIGRATOR RUNTIME; do
    export "ORDELAN_LOCAL_DB_${role}_PASSWORD=$(openssl rand -hex 24)"
  done
  export ORDELAN_LOCAL_DB_HOST_PORT=55439
  dc "$dst" up -d --wait --pull never db
)
db() {
  local project=$1 role=$2
  shift 2
  dc "$project" exec -T db sh -eu -c '
    role=$1
    command=$2
    shift 2
    case "$role" in
      migrator) export PGPASSWORD="$ORDELAN_LOCAL_DB_MIGRATOR_PASSWORD" ;;
      runtime) export PGPASSWORD="$ORDELAN_LOCAL_DB_RUNTIME_PASSWORD" ;;
      probe) export PGPASSWORD="$ORDELAN_LOCAL_DB_APP_PASSWORD" ;;
    esac
    export PGHOST=127.0.0.1 PGPORT=5432 PGDATABASE=ordelan_local PGUSER="ordelan_$role"
    exec "$command" "$@"
  ' sh "$role" "$@"
}
sql() {
  local project=$1 role=$2
  shift 2
  db "$project" "$role" psql -X -w -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -At "$@"
}
stamp() {
  sql "$1" migrator -c "SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"');"
}
for tool in psql pg_dump pg_restore; do
  db "$src" migrator "$tool" --version
  db "$dst" migrator "$tool" --version
done
for project in "$src" "$dst"; do
  echo "$project"
  sql "$project" migrator -c 'SHOW server_version' -c "
    SELECT extname, extversion, extnamespace::regnamespace
    FROM pg_extension WHERE extname IN ('postgis', 'btree_gist') ORDER BY extname;"
done

sql "$dst" migrator <<'SQL'
BEGIN;
DROP SCHEMA ordelan, ordelan_meta RESTRICT;
COMMIT;
SQL
test "$(sql "$dst" migrator -c "
  SELECT count(*) FROM pg_namespace WHERE nspname IN ('ordelan','ordelan_meta');")" = 0
test "$(sql "$dst" migrator -c "SELECT has_database_privilege(current_database(), 'CREATE');")" = t
echo 'Target application schemas absent; migrator can create them.'

sql "$src" migrator <<'SQL'
BEGIN;
CREATE TABLE ordelan.gbm_t09_restore_fixture (id integer PRIMARY KEY);
CREATE TABLE ordelan.gbm_t09_private_fixture (id integer PRIMARY KEY);
INSERT INTO ordelan.gbm_t09_restore_fixture VALUES (42);
INSERT INTO ordelan.gbm_t09_private_fixture VALUES (44);
GRANT SELECT ON ordelan.gbm_t09_restore_fixture TO ordelan_runtime;
COMMIT;
SQL
echo "Pre-snapshot commit watermark: $(stamp "$src")"
echo "Dump start: $(stamp "$src")"
db "$src" migrator pg_dump -w --format=custom --schema=ordelan --schema=ordelan_meta > "$work/restore.dump"
echo "Dump complete: $(stamp "$src")"
sql "$src" migrator -c 'INSERT INTO ordelan.gbm_t09_restore_fixture VALUES (43);'
echo "Post-snapshot commit watermark: $(stamp "$src")"

echo "Restore start: $(stamp "$dst")"
db "$dst" migrator pg_restore -w --dbname=ordelan_local --exit-on-error --no-owner --no-acl < "$work/restore.dump"
echo "Archive restored: $(stamp "$dst")"
sql "$dst" migrator <<'SQL'
BEGIN;
REVOKE ALL ON SCHEMA ordelan, ordelan_meta FROM PUBLIC;
GRANT USAGE ON SCHEMA ordelan TO ordelan_runtime;
REVOKE ALL ON TABLE ordelan.users, ordelan.auth_identities, ordelan.roles, ordelan.user_roles
  FROM PUBLIC, ordelan_probe, ordelan_runtime;
GRANT SELECT ON TABLE ordelan.users, ordelan.auth_identities, ordelan.roles, ordelan.user_roles
  TO ordelan_runtime;
GRANT SELECT ON ordelan.gbm_t09_restore_fixture TO ordelan_runtime;
COMMIT;
SQL
echo "Grants applied: $(stamp "$dst")"

journal='SELECT count(*) FROM ordelan_meta.migration_journal;
SELECT id, hash, created_at FROM ordelan_meta.migration_journal ORDER BY id;'
sql "$src" migrator -c "$journal" > "$work/source-journal"
sql "$dst" migrator -c "$journal" > "$work/target-journal"
diff -u "$work/source-journal" "$work/target-journal"
test "$(head -n 1 "$work/target-journal")" = 2
cat "$work/target-journal"
owners=$(sql "$dst" migrator -c "
  SELECT nspname, pg_get_userbyid(nspowner) FROM pg_namespace
  WHERE nspname IN ('ordelan','ordelan_meta') ORDER BY nspname;
  SELECT c.relname, pg_get_userbyid(c.relowner)
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'ordelan_meta' AND c.relname = 'migration_journal';")
test "$owners" = "$(printf '%s\n' 'ordelan|ordelan_migrator' 'ordelan_meta|ordelan_migrator' 'migration_journal|ordelan_migrator')"
printf '%s\n' "$owners"
restricted=$(sql "$dst" migrator -c "
  SELECT rolname, rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls
  FROM pg_roles WHERE rolname IN ('ordelan_probe','ordelan_runtime','ordelan_migrator')
  ORDER BY rolname;")
test "$restricted" = "$(printf '%s\n' 'ordelan_migrator|f|f|f|f|f' 'ordelan_probe|f|f|f|f|f' 'ordelan_runtime|f|f|f|f|f')"
printf '%s\n' "$restricted"

rows='SELECT id FROM ordelan.gbm_t09_restore_fixture ORDER BY id;'
test "$(sql "$src" migrator -c "$rows")" = "$(printf '%s\n' 42 43)"
test "$(sql "$dst" runtime -c "$rows")" = 42
test "$(sql "$dst" migrator -c 'SELECT id FROM ordelan.gbm_t09_private_fixture;')" = 44
test "$(sql "$dst" runtime -c 'SELECT count(*) FROM ordelan.users;')" = 0
test "$(sql "$dst" probe -c 'SELECT 1;')" = 1
echo 'Source rows 42,43; target runtime row 42; target owner private row 44; runtime users count 0; probe SELECT 1.'

deny() {
  local role=$1 statement=$2 status=0
  sql "$dst" "$role" -c "$statement" > "$work/denial" 2>&1 || status=$?
  test "$status" = 1
  rg 'ERROR: +42501:' "$work/denial"
  printf '%s denied: %s\n' "$role" "$statement"
}
deny runtime 'BEGIN; INSERT INTO ordelan.gbm_t09_restore_fixture VALUES (45); ROLLBACK;'
deny runtime 'BEGIN; UPDATE ordelan.gbm_t09_restore_fixture SET id = 45; ROLLBACK;'
deny runtime 'BEGIN; DELETE FROM ordelan.gbm_t09_restore_fixture; ROLLBACK;'
deny runtime 'BEGIN; CREATE TABLE ordelan.gbm_t09_denied (id integer); ROLLBACK;'
deny runtime 'SELECT id FROM ordelan.gbm_t09_private_fixture;'
deny probe 'SELECT id FROM ordelan.gbm_t09_restore_fixture;'
deny probe 'SELECT id FROM ordelan.gbm_t09_private_fixture;'
deny runtime 'SELECT id FROM ordelan_meta.migration_journal;'
deny probe 'SELECT id FROM ordelan_meta.migration_journal;'
echo "Verification complete: $(stamp "$dst")"
```

## Independent lead corroboration

Michael reported a separate run on main at `faa9db214373b1000b8f0fbd639ada2ee8b33612`, using Node 24.23.0, pnpm 12.26.0, and PostgreSQL dump and restore clients 17.11. He ran `pnpm db:migrate` twice on the source and inserted a synthetic user with a UUID ending in `0042`. The dump ran from 15:20:04 to 15:20:06 UTC on 2026-12-07. He then inserted the synthetic user ending in `0043`.

In the second disposable Compose project, he created the empty `ordelan_restore_fixture` database, installed PostGIS and `btree_gist`, and granted database CREATE to the target migrator. The restore ran from 15:20:11 to 15:20:12 UTC. He reapplied role grants separately.

```sh
pg_dump -w -h 127.0.0.1 -U ordelan_migrator -d ordelan_local --format=custom --schema=ordelan --schema=ordelan_meta
pg_restore -w -h 127.0.0.1 -U ordelan_migrator -d ordelan_restore_fixture --exit-on-error --no-owner --no-acl
```

The target runtime read returned only the user ending in `0042`. Both journal hashes and timestamps matched the source, and the target migrator owned both restored schemas and the journal. Runtime writes, runtime journal read, and probe private read were denied with SQLSTATE `42501`. Michael verified that both projects' containers and volumes were absent after cleanup.

## Volume preflight correction

The original negated `rg` check could continue on a matching volume under Bash `set -e`. The revised preflight exits explicitly before installing the Compose cleanup trap when the inventory contains either intended volume name.

The updated script passed `bash -n`. A Bash test replaced Docker with a shell function that supplied one matching volume name at a time, returned empty results for all project-label checks, and rejected any unexpected Docker call. Both `ordelan-gbm-t09-src_local-db` and `ordelan-gbm-t09-dst_local-db` produced `Refusing to reuse existing volume` with the matching name and exited with status 1 before any Compose startup or teardown. The test used synthetic inventory entries and made no Docker calls.

A second test injected `rg` exit status 2. Preflight reported the inventory check failure, removed its temporary directory and exited with status 2 before any Compose call. The isolated denial checker also exited with status 2 when its search failed, even with a synthetic SQLSTATE `42501` in the output.

A teardown test simulated source startup exiting with status 7 and source teardown exiting with status 8. The trap still attempted destination teardown and removed the temporary directory, then reported cleanup failure and exited with status 1. These tests used shell substitutes for Docker and PostgreSQL commands.

## Outbox and receipt restore, December 14, 2026

A second rehearsal on main at `bf55d73442265771902d61a6b20ea0eb7b247108` covered the four checked-in migrations, including outbox events and consumer receipts. It ran against separate loopback-only PostgreSQL 17.12 clusters with fresh credentials and no worker, relay, or external integrations. Only the two Ordelan application schemas were archived. This was a plain PostgreSQL rehearsal, not the PostGIS Compose route, a managed backup, or T20 reconciliation evidence.

1. Run the repository migrator twice on the source as its restricted migration role. Commit synthetic event and receipt UUIDs ending in `11`. As the source schema owner, use `pg_dump --format=custom --schema=ordelan --schema=ordelan_meta --file="$DUMP_FILE"`. Only after the archive completes, commit a second event and receipt ending in `12`.
2. Restore as the target migrator using `pg_restore --dbname=ordelan_local --exit-on-error --no-owner --no-acl "$DUMP_FILE"`. The target had fresh restricted roles and neither application schema before restore. Compare the two source rows with the single target row in each table and compare the full ordered journal on both sides.
3. Give target runtime schema usage and rerun the repository migrator. Confirm a new runtime outbox INSERT is still denied. Apply the reviewed identity-table SELECT and outbox INSERT grants as the target owner, then test both allowed operations and each denied operation independently.

| Check                          | Observed                                                                                                                                                 |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source and target rows         | Source: `11` and `12`. Target: only `11`, in both outbox and receipts.                                                                                   |
| Journal and ownership          | All four ordered journal IDs, hashes, and timestamps matched. Target migrator owned the outbox and receipt tables.                                       |
| Before reapplying grants       | Rerunning the migrator left runtime outbox INSERT denied with `42501`.                                                                                   |
| After reapplying grants        | Runtime read the identity table and inserted synthetic event `13` inside a transaction; rollback left no event. Probe `SELECT 1` passed.                 |
| Denied after reapplying grants | Runtime outbox SELECT, UPDATE, DELETE and receipt SELECT/INSERT; probe outbox and receipt SELECT; both roles' journal SELECT. All nine returned `42501`. |

The pre-snapshot UTC watermark was `22:31:27.495850` and the post-snapshot watermark was `22:31:27.642184`. The local archive took 85 ms to write and 56 ms to restore using PostgreSQL 17.12 clients. Those timings cover the tiny synthetic archive only, not recovery objectives or time to resume services. Both clusters and the temporary archive were removed on exit.
