#!/usr/bin/env bash
# Supervised synthetic host only. Does not install, launch, or test a phone.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../../.." && pwd -P)
support="$root/infrastructure/mobile/booking-preview"
cd "$root"
fail() { printf '%s\n' "$1" >&2; exit 1; }
[[ "$(uname -s)" = Linux || "$(uname -s)" = Darwin ]] ||
  fail 'Requires a Linux/macOS POSIX host; native Windows is not supported.'
[[ "$(id -u)" != 0 ]] || fail 'Use a non-root local development account.'
[[ "${1:-}" = prepare || "${1:-}" = run ]] ||
  fail 'Usage: run-phone-fixture.sh prepare REVIEWED_SHA | run REVIEWED_SHA PRIVATE_DIR PG_PORT'
mode=$1
sha=${2:-}
[[ "$sha" =~ ^[0-9a-f]{40}$ && "$(git rev-parse HEAD)" = "$sha" ]] ||
  fail 'Checkout does not match the explicitly reviewed revision.'
git diff --quiet "$sha" -- infrastructure packages apps/api ||
  fail 'Fixture source or API/database files differ from the reviewed revision.'
[[ -z "$(git ls-files --others --exclude-standard -- infrastructure packages apps/api)" ]] ||
  fail 'Unexpected untracked fixture or API/database files.'
fixture_openssl=${ORDELAN_FIXTURE_OPENSSL:-openssl}
if ! fixture_openssl_version=$("$fixture_openssl" version 2>/dev/null) ||
   [[ "$fixture_openssl_version" != 'OpenSSL 3.'* ]]; then
  fail 'OpenSSL 3 is required. Set ORDELAN_FIXTURE_OPENSSL to your existing OpenSSL 3 executable.'
fi
if [[ "$mode" = prepare ]]; then
  [[ "$#" = 2 ]] || fail 'Expected prepare REVIEWED_SHA only.'
  parent=$(cd "${TMPDIR:-/tmp}" && pwd -P)
  [[ "$parent" != "$root" && "$parent" != "$root/"* ]] ||
    fail 'Keep private fixture material outside the checkout.'
  d=$(mktemp -d "$parent/ordelan-phone.XXXXXXXX")
  trap 'status=$?; if [[ "$status" != 0 ]]; then rm -rf -- "$d"; fi' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  # The public root is shared by the two builds and this one local fixture.
  # The root signing key is destroyed as soon as the sole leaf is issued.
  "$fixture_openssl" req -new -x509 -newkey rsa:2048 -nodes -days 1 \
    -subj '/CN=Ordelan private phone root' \
    -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' \
    -addext 'keyUsage=critical,keyCertSign,cRLSign' \
    -keyout "$d/ca.key" -out "$d/ca.pem" >/dev/null 2>&1 ||
    fail 'Could not generate the private fixture CA.'
  "$fixture_openssl" req -new -newkey rsa:2048 -nodes -subj '/CN=127.0.0.1' \
    -keyout "$d/key.pem" -out "$d/leaf.csr" >/dev/null 2>&1 ||
    fail 'Could not generate the private fixture leaf key and request.'
  printf '%s\n' 'basicConstraints=critical,CA:FALSE' \
    'extendedKeyUsage=serverAuth' 'subjectAltName=IP:127.0.0.1' >"$d/leaf.ext"
  "$fixture_openssl" x509 -req -in "$d/leaf.csr" -CA "$d/ca.pem" -CAkey "$d/ca.key" \
    -CAcreateserial -days 1 -sha256 -extfile "$d/leaf.ext" -out "$d/cert.pem" >/dev/null 2>&1 ||
    fail 'Could not sign the private fixture leaf certificate.'
  rm -- "$d/ca.key" "$d/ca.srl" "$d/leaf.csr" "$d/leaf.ext"
  printf '%s\n' "$sha" >"$d/source-sha"
  printf 'Private fixture directory: %s\nPublic CA for both builds: %s/ca.pem\n' "$d" "$d"
  exit 0
fi

[[ "$#" = 4 && -t 0 ]] || fail 'Run requires REVIEWED_SHA PRIVATE_DIR PG_PORT and an operator terminal.'
d=$3
port=$4
[[ "$port" =~ ^[1-9][0-9]{4}$ && "$port" -ge 49152 && "$port" -le 65535 ]] ||
  fail 'Choose an unused local PostgreSQL port (49152–65535).'
: "${PG_BIN:?Set PG_BIN to the local PostgreSQL 17 bin directory}"
[[ "$PG_BIN" = /* ]] || fail 'PG_BIN must be an absolute local path.'
[[ "$("$PG_BIN/postgres" --version)" =~ ^postgres\ \(PostgreSQL\)\ 17\. ]] ||
  fail 'PostgreSQL 17 is required.'
# Refuse symlinks, existing session/database material, foreign ownership, or
# directories inside the checkout. Only the one-use prepare directory fits.
d=$(node --input-type=module - "$d" "$root" "$sha" <<'JS'
import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import process from "node:process";
const [input, root, sha] = process.argv.slice(2);
const d = realpathSync(input);
const owner = process.getuid();
const dir = lstatSync(input);
const files = ["ca.pem", "cert.pem", "key.pem", "source-sha"];
const fromRoot = relative(root, d);
if (!isAbsolute(input) || input !== d || !dir.isDirectory() ||
    dir.uid !== owner || (dir.mode & 0o777) !== 0o700 ||
    !/^ordelan-phone\.[A-Za-z0-9]{8}$/.test(basename(d)) ||
    dirname(d) === d || !(fromRoot === ".." || fromRoot.startsWith("../")) ||
    JSON.stringify(readdirSync(d).sort()) !== JSON.stringify(files) ||
    files.some(name => {
      const f = lstatSync(join(d, name));
      return !f.isFile() || f.uid !== owner || (f.mode & 0o077) !== 0 || f.nlink !== 1;
    }) ||
    readFileSync(join(d,"source-sha"),"utf8") !== sha + "\n")
  throw new Error("Not a fresh owner-private phone fixture directory");
process.stdout.write(d);
JS
)
"$fixture_openssl" verify -no-CApath -no-CAstore -CAfile "$d/ca.pem" -verify_ip 127.0.0.1 -purpose sslserver "$d/cert.pem" >/dev/null
if ! certificate_public_key=$("$fixture_openssl" x509 -in "$d/cert.pem" -pubkey -noout 2>/dev/null) ||
   [[ -z "$certificate_public_key" ]]; then
  fail 'Could not read the fixture leaf certificate public key.'
fi
# The prepared key is unencrypted. Node rejects encrypted keys without
# prompting or reading the operator's terminal input.
if ! derived_public_key=$(node --input-type=module - "$d/key.pem" 2>/dev/null <<'JS'
import { createPrivateKey, createPublicKey } from "node:crypto";
import { readFileSync } from "node:fs";
import process from "node:process";
const key = createPrivateKey(readFileSync(process.argv[2]));
process.stdout.write(createPublicKey(key).export({ type: "spki", format: "pem" }));
JS
) || [[ -z "$derived_public_key" ]]; then
  fail 'Could not read the fixture leaf private key.'
fi
[[ "$certificate_public_key" = "$derived_public_key" ]] ||
  fail 'Fixture leaf and private key do not match.'
# Build before starting the 20-minute actor session. Never overwrite another host script.
host_script="$root/apps/api/scripts/isolated-booking-host.mjs"
[[ ! -e "$host_script" && ! -L "$host_script" ]] || fail 'Disposable host script already exists.'
[[ -x "$root/node_modules/.bin/tsc" ]] ||
  fail 'Install the reviewed frozen monorepo dependencies first.'
(cd apps/api; pnpm exec tsc)
# The marker is consumed only after toolchain/certificate/build validation.
# Refuse a second run, including after a partial database initialization.
( set -o noclobber; printf '%s\n' "$sha" >"$d/used" )
source "$support/fixture-host-shutdown.sh"
host=
host_temp=
db_start_attempted=false
cleanup() {
  status=$?
  trap - EXIT INT TERM
  if [[ -n "$host" ]] && ! stop_fixture_host "$host"; then
    printf '%s\n' 'Fixture host did not stop cleanly; private directory retained.' >&2
    status=1
  fi
  if [[ "$db_start_attempted" = true ]]; then
    if "$PG_BIN/pg_ctl" -D "$d/db" status >/dev/null 2>&1; then
      if ! "$PG_BIN/pg_ctl" -D "$d/db" -m fast -w stop >/dev/null 2>&1; then
        printf '%s\n' 'Disposable database did not stop cleanly; private directory retained.' >&2
        status=1
      fi
    else
      # An interrupted startup can leave a server before postmaster.pid exists.
      # Do not guess a PID or delete the directory when its status is unknown.
      printf 'Disposable database status unknown; it may still listen on 127.0.0.1:%s. Verify the exact cluster stopped before discarding %s.\n' "$port" "$d" >&2
      status=1
    fi
  fi
  if [[ -n "$host_temp" ]]; then
    # Only delete a destination that is a hard link to our own temporary file.
    if [[ "$host_script" -ef "$host_temp" ]]; then
      rm -- "$host_script" || status=1
    fi
    rm -- "$host_temp" || status=1
  fi
  # Remove the one-use material only after a clean shutdown. On any error the
  # supervisor must inspect the reported directory and discard it, never reuse.
  if [[ "$status" = 0 ]]; then
    rm -rf -- "$d" || status=1
  else
    printf 'STOP: do not reuse this fixture. Private directory: %s\n' "$d" >&2
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Isolate libpq from the operator's existing database environment.
while IFS= read -r var; do
  [[ "$var" != PG* || "$var" = PG_BIN ]] || unset "$var"
done < <(compgen -e)
export PGHOST=127.0.0.1 PGPORT="$port" PGDATABASE=ordelan_local PGUSER=ordelan_bootstrap
export PGCONNECT_TIMEOUT=3 PGSSLMODE=disable
export PGPASSWORD
PGPASSWORD=$("$fixture_openssl" rand -hex 32)
printf '%s\n' "$PGPASSWORD" >"$d/pgpw"
"$PG_BIN/initdb" -A scram-sha-256 -U "$PGUSER" --pwfile="$d/pgpw" -D "$d/db" --no-locale --encoding=UTF8 >/dev/null
rm -- "$d/pgpw"
db_start_attempted=true
"$PG_BIN/pg_ctl" -D "$d/db" -l "$d/postgres.log" -o "-h 127.0.0.1 -p $port -c unix_socket_directories=" -w start >/dev/null
# Check the fresh random bootstrap login and actual data path before any write.
[[ "$("$PG_BIN/psql" -X -qAt -d postgres -v ON_ERROR_STOP=1 -c 'SHOW data_directory')" = "$d/db" ]] ||
  fail 'Database identity does not match the disposable cluster.'
"$PG_BIN/psql" -X -q -v ON_ERROR_STOP=1 -d postgres -c 'CREATE DATABASE ordelan_local'
probe_pw=$("$fixture_openssl" rand -hex 32)
migrate_pw=$("$fixture_openssl" rand -hex 32)
runtime_pw=$("$fixture_openssl" rand -hex 32)
# All substituted values are newly generated lowercase hex (not shell arguments).
"$PG_BIN/psql" -X -q -v ON_ERROR_STOP=1 >"$d/database-setup.log" 2>&1 <<SQL
CREATE ROLE ordelan_probe LOGIN PASSWORD '$probe_pw';
CREATE ROLE ordelan_migrator LOGIN PASSWORD '$migrate_pw';
CREATE ROLE ordelan_runtime LOGIN PASSWORD '$runtime_pw';
REVOKE CONNECT,TEMPORARY ON DATABASE ordelan_local FROM PUBLIC;
GRANT CONNECT ON DATABASE ordelan_local TO ordelan_probe, ordelan_migrator, ordelan_runtime;
GRANT CREATE ON DATABASE ordelan_local TO ordelan_migrator;
CREATE SCHEMA ordelan AUTHORIZATION ordelan_migrator;
CREATE SCHEMA ordelan_meta AUTHORIZATION ordelan_migrator;
REVOKE ALL ON SCHEMA ordelan, ordelan_meta FROM PUBLIC;
GRANT USAGE ON SCHEMA ordelan TO ordelan_runtime;
CREATE EXTENSION btree_gist;
SQL
export DATABASE_MIGRATION_URL="postgresql://ordelan_migrator:$migrate_pw@127.0.0.1:$port/ordelan_local"
export DATABASE_URL="postgresql://ordelan_runtime:$runtime_pw@127.0.0.1:$port/ordelan_local"
node packages/database/src/migrate.mjs
unset PGPASSWORD probe_pw migrate_pw runtime_pw
# Keep the existing reviewed fixture implementation and scoped roles unchanged.
# Copy into an owned private sibling first. Publish by an exclusive hard link
# only after the complete copy succeeds. Cleanup can identify ownership even
# if interrupted immediately after publication, and never deletes another file.
host_temp=$(mktemp "$root/apps/api/scripts/.phone-fixture-host.XXXXXXXX")
cat "$support/isolated-booking-host.mjs" >"$host_temp"
node --input-type=module -e 'import {linkSync} from "node:fs"; import process from "node:process"; linkSync(process.argv[1], process.argv[2]);' "$host_temp" "$host_script"
node "$host_script" --disposable-simulator-execution-fixture "$d" >"$d/host.log" 2>&1 &
host=$!
wait_for_file() {
  local file=$1
  for _ in $(seq 1 100); do
    fixture_host_active "$host" || fail 'Disposable fixture host stopped.'
    [[ ! -f "$file" ]] || return 0
    sleep 0.1
  done
  fail 'Timed out waiting for fixture acknowledgment; stop, do not replay.'
}
wait_for_file "$d/simulator-session.json"
origin=$(node --input-type=module - "$d/simulator-session.json" <<'JS'
import { readFileSync } from "node:fs";
import process from "node:process";
const {origin} = JSON.parse(readFileSync(process.argv[2], "utf8"));
const url = new URL(origin);
if (origin !== url.origin || url.protocol !== "https:" ||
    url.hostname !== "127.0.0.1" || !url.port || ["8081","8082"].includes(url.port))
  throw new Error("Unexpected fixture origin");
process.stdout.write(origin);
JS
)
# Host-only probe, never use -k, ignore proxy configuration, no redirects.
status=$(curl --disable --silent --noproxy '*' --cacert "$d/ca.pem" --connect-timeout 3 --max-time 5 --output /dev/null --write-out '%{http_code}' "$origin/")
[[ "$status" = 404 ]] || fail 'Host HTTPS preflight failed.'
printf 'Host-side direct HTTPS 404: %s\nCustomer session: %s/simulator-session.json\nFounder operator session (PC only): %s/dispatch-operator-session.json\n' "$origin" "$d" "$d"
printf '%s\n' 'No phone launch or device acceptance performed. Use the documented USB workflow in a second terminal.'
for phase in partner-execution customer-confirmation customer-final-read; do
  printf 'After confirming the previous same-booking step, enter %s (or stop): ' "$phase"
  IFS= read -r command || fail 'Operator terminal closed; stopping fixture.'
  [[ "$command" != stop ]] || exit 0
  [[ "$command" = "$phase" ]] || fail 'Unexpected phase; stop rather than issue another session.'
  [[ ! -e "$d/$phase-session.json" ]] || fail 'Session already exists; stop.'
  fixture_host_active "$host" || fail 'Fixture host stopped.'
  kill -USR2 "$host"
  wait_for_file "$d/$phase-session.json"
  printf 'Issued private %s handoff: %s/%s-session.json\n' "$phase" "$d" "$phase"
done
printf '%s\n' 'After final Customer read, enter stop to shut down this disposable fixture.'
IFS= read -r command || fail 'Operator terminal closed; stopping fixture.'
[[ "$command" = stop ]] || fail 'Unexpected command; stopping fixture.'
