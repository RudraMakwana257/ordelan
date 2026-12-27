#!/usr/bin/env bash
# Private draft: run only in a disposable macOS checkout/runner.
set -euo pipefail
umask 077
test "$(uname -s)" = Darwin
test "${CI:-}" = true
test "${GITHUB_ACTIONS:-}" = true
: "${RUNNER_TEMP:?Use a disposable macOS Actions runner}"
: "${PG_BIN:?Set the PostgreSQL 17 bin directory}"
: "${SUPPORT_DIR:?Set the directory with the fixture, Swift, and provisioning files}"
: "${SOURCE_SHA:?Set the expected checkout SHA}"
test "$(git rev-parse HEAD)" = "$SOURCE_SHA"
test ! -e apps/customer-mobile/ios
test ! -e apps/customer-mobile/app/native-booking-fixture.local.tsx
test ! -e apps/customer-mobile/app/native-booking-bootstrap.local.ts
test ! -e apps/api/scripts/isolated-booking-host.mjs
d=$(mktemp -d "$RUNNER_TEMP/ordelan-booking.XXXXXXXX")
root=$PWD
source "$SUPPORT_DIR/fixture-host-shutdown.sh"
device=
metro=
host=
fixture_db_ready=false
fixture_db_start_attempted=false
fixture_mode=--disposable-simulator-fixture
if [[ "${ORDELAN_ENABLE_SYNTHETIC_DISPATCH:-}" = yes ]]; then
  fixture_mode=--disposable-simulator-dispatch-fixture
fi
if [[ "${ORDELAN_ENABLE_SYNTHETIC_EXECUTION:-}" = yes ]]; then
  test "$fixture_mode" = --disposable-simulator-dispatch-fixture
  test "${ORDELAN_ENABLE_PARTNER_OFFER_UI:-}" = yes
  fixture_mode=--disposable-simulator-execution-fixture
fi
partner_ui=false
if [[ "${ORDELAN_ENABLE_PARTNER_OFFER_UI:-}" = yes ]]; then
  test "$fixture_mode" != --disposable-simulator-fixture
  partner_ui=true
  source "$SUPPORT_DIR/native-partner-runner.sh"
fi
report_failed_fixture_counts() {
  local counts
  if counts=$(PGCONNECT_TIMEOUT=3 PGOPTIONS='-c statement_timeout=3000 -c default_transaction_read_only=on' \
    "$PG_BIN/psql" -X -qAt -v ON_ERROR_STOP=1 -F ' ' 2>/dev/null <<'SQL'
SELECT (SELECT count(*) FROM ordelan.staging_quotes),
       (SELECT count(*) FROM ordelan.staging_requested_bookings),
       (SELECT count(*) FROM ordelan.staging_admission_records),
       (SELECT count(*) FROM ordelan.staging_booking_request_keys),
       (SELECT count(*) FROM ordelan.outbox_events);
SQL
  ) && [[ "$counts" =~ ^([0-9]+)\ ([0-9]+)\ ([0-9]+)\ ([0-9]+)\ ([0-9]+)$ ]]; then
    printf 'Discarded fixture counts: quotes=%s bookings=%s admissions=%s claims=%s outbox=%s\n' \
      "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" "${BASH_REMATCH[3]}" "${BASH_REMATCH[4]}" "${BASH_REMATCH[5]}"
  else
    printf '%s\n' 'Discarded fixture counts unavailable.'
  fi
}
cleanup() {
  local status=$?
  local preserve_fixture=false
  trap - EXIT
  if [[ -n "$host" ]] && ! stop_fixture_host "$host"; then
    printf '%s\n' 'Disposable fixture host did not shut down cleanly.' >&2
    if [[ "$status" -eq 0 ]]; then status=1; fi
  fi
  if [[ -n "$metro" ]]; then kill "$metro" 2>/dev/null || true; wait "$metro" 2>/dev/null || true; fi
  if [[ -n "$device" ]]; then xcrun simctl shutdown "$device" 2>/dev/null || true; xcrun simctl delete "$device" || true; fi
  if [[ "$status" -ne 0 && "$fixture_db_ready" = true ]]; then
    report_failed_fixture_counts || true
  fi
  if [[ "$fixture_db_start_attempted" = true ]] &&
    ! "$PG_BIN/pg_ctl" -D "$d/db" -m fast -w stop >/dev/null 2>&1; then
    printf '%s\n' 'Disposable fixture database did not shut down cleanly; private fixture retained.' >&2
    preserve_fixture=true
    if [[ "$status" -eq 0 ]]; then status=1; fi
  fi
  cp "$d/app-package.json" "$root/apps/customer-mobile/package.json" 2>/dev/null || true
  if [[ "$partner_ui" = true && -f "$d/partner-package.json" ]]; then
    cp "$d/partner-package.json" "$root/apps/partner-mobile/package.json" 2>/dev/null || true
    rm -rf "$root/apps/partner-mobile/ios" || true
  fi
  rm -f "$root/apps/customer-mobile/app/native-booking-fixture.local.tsx" \
    "$root/apps/customer-mobile/app/native-booking-bootstrap.local.ts" "$root/apps/api/scripts/isolated-booking-host.mjs"
  if [[ -f "$d/host.log" ]]; then
    grep -E '^fixture-transport: tcp=[0-9]+ tls=[0-9]+ certificate-alert=[0-9]+ other-tls-error=[0-9]+$' "$d/host.log" || true
    grep -E '^fixture-tls-other: reset=[0-9]+ timeout=[0-9]+ unclassified=[0-9]+$' "$d/host.log" || true
    grep -E '^fixture-http: (quote|request|read) [0-9]{3}$' "$d/host.log" || true
  fi
  if [[ "$preserve_fixture" = false ]]; then rm -rf "$d" || true; fi
  rm -rf "$root/apps/customer-mobile/ios" || true
  exit "$status"
}
trap cleanup EXIT
node --test "$SUPPORT_DIR"/{native-booking-bootstrap,fixture-host-shutdown,fixture-transport}.test.mjs
if [[ "$partner_ui" = true ]]; then
  node --test "$SUPPORT_DIR"/{founder-queue-client,founder-queue-preview,native-partner-offer,execution-session-refresh}.test.mjs
fi
cp apps/customer-mobile/package.json "$d/app-package.json"
cp "$SUPPORT_DIR/isolated-booking-host.mjs" apps/api/scripts/
cp "$SUPPORT_DIR/native-booking-entry.tsx" apps/customer-mobile/app/native-booking-fixture.local.tsx
cp "$SUPPORT_DIR/native-booking-bootstrap.ts" apps/customer-mobile/app/native-booking-bootstrap.local.ts
node --input-type=module - <<'JS'
import fs from "node:fs";
const path = "apps/customer-mobile/package.json";
const original = JSON.parse(fs.readFileSync(path, "utf8"));
original.main = "app/native-booking-fixture.local.tsx";
fs.writeFileSync(path, JSON.stringify(original, null, 2) + "\n");
JS
(cd apps/api; pnpm exec tsc)
(cd apps/customer-mobile; pnpm exec expo prebuild --platform ios --no-install; cd ios; pod install)
runtime=com.apple.CoreSimulator.SimRuntime.iOS-26-5
device=$(xcrun simctl create Ordelan-Booking-CI com.apple.CoreSimulator.SimDeviceType.iPhone-17 "$runtime")
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b
bundle=in.ordelan.local.customer
(cd apps/customer-mobile/ios
  # Reuse the target generator in a disposable generated project only.
  sed 's/"Release"/"Debug"/g' "$root/infrastructure/mobile/add-ios-safety-help-ui-test.rb" > "$d/add-target.rb"
  ruby "$d/add-target.rb" Ordelan.xcodeproj Ordelan "$bundle" "$SUPPORT_DIR/BookingPreviewUITests.swift"
  xcodebuild -workspace Ordelan.xcworkspace -scheme SafetyHelpUITests -configuration Debug \
    -sdk iphonesimulator -destination "id=$device" -derivedDataPath "$d/build" -jobs 2 \
    -parallel-testing-enabled NO CODE_SIGNING_ALLOWED=NO build-for-testing -quiet
)
app="$d/build/Build/Products/Debug-iphonesimulator/Ordelan.app"
test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$app/Info.plist")" = "$bundle"
xcrun simctl install "$device" "$app"
start_preview_metro() {
  local directory=$1
  (cd "$directory"; exec node node_modules/expo/bin/cli start --localhost --port 8081) >"$d/metro.log" 2>&1 &
  metro=$!
  for _ in $(seq 1 60); do
    if curl -fsS http://127.0.0.1:8081/status 2>/dev/null | grep -q 'packager-status:running'; then break; fi
    kill -0 "$metro"
    sleep 1
  done
  curl -fsS http://127.0.0.1:8081/status | grep -q 'packager-status:running'
}
stop_preview_metro() {
  kill "$metro" 2>/dev/null || true
  wait "$metro" 2>/dev/null || true
  metro=
  # Metro must release the fixed debug port before the other app can use it.
  for _ in $(seq 1 15); do
    if ! curl -fsS http://127.0.0.1:8081/status >/dev/null 2>&1; then return; fi
    sleep 1
  done
  return 1
}
if [[ "$partner_ui" = true ]]; then prepare_native_partner; fi
start_preview_metro apps/customer-mobile

# Trust an ephemeral root only on the new simulator. Keep ATS and hostname checks.
cat > "$d/ca.conf" <<'OPENSSL'
[req]
distinguished_name = identity
x509_extensions = root
prompt = no
[identity]
CN = Ordelan CI Test Root
[root]
basicConstraints = critical, CA:TRUE, pathlen:0
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash
OPENSSL
openssl req -new -x509 -newkey rsa:2048 -nodes -days 1 -config "$d/ca.conf" -keyout "$d/ca.key" -out "$d/ca.pem" >/dev/null 2>&1
openssl req -new -newkey rsa:2048 -nodes -subj /CN=127.0.0.1 -keyout "$d/key.pem" -out "$d/tls.csr" >/dev/null 2>&1
printf '%s\n' 'basicConstraints=critical,CA:FALSE' 'extendedKeyUsage=serverAuth' 'subjectAltName=IP:127.0.0.1' > "$d/tls.ext"
openssl x509 -req -in "$d/tls.csr" -CA "$d/ca.pem" -CAkey "$d/ca.key" -CAcreateserial -days 1 -sha256 -extfile "$d/tls.ext" -out "$d/cert.pem" >/dev/null 2>&1
xcrun simctl keychain "$device" add-root-cert "$d/ca.pem"

export PGHOST=127.0.0.1 PGPORT=54682 PGDATABASE=ordelan_local PGUSER=ordelan_bootstrap
export PGPASSWORD=synthetic-local-bootstrap
printf '%s\n' "$PGPASSWORD" > "$d/pgpw"
"$PG_BIN/initdb" -A scram-sha-256 -U "$PGUSER" --pwfile="$d/pgpw" -D "$d/db" --no-locale --encoding=UTF8 >/dev/null
fixture_db_start_attempted=true
"$PG_BIN/pg_ctl" -D "$d/db" -l "$d/postgres.log" -o "-h 127.0.0.1 -p $PGPORT -c unix_socket_directories=" -w start >/dev/null
"$PG_BIN/psql" -X -v ON_ERROR_STOP=1 -d postgres -c 'CREATE DATABASE ordelan_local' >/dev/null
"$PG_BIN/psql" -X -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
CREATE ROLE ordelan_probe LOGIN PASSWORD 'synthetic-probe';
CREATE ROLE ordelan_migrator LOGIN PASSWORD 'synthetic-migrate';
CREATE ROLE ordelan_runtime LOGIN PASSWORD 'synthetic-runtime';
REVOKE CONNECT,TEMPORARY ON DATABASE ordelan_local FROM PUBLIC;
GRANT CONNECT ON DATABASE ordelan_local TO ordelan_probe, ordelan_migrator, ordelan_runtime;
GRANT CREATE ON DATABASE ordelan_local TO ordelan_migrator;
CREATE SCHEMA ordelan AUTHORIZATION ordelan_migrator;
CREATE SCHEMA ordelan_meta AUTHORIZATION ordelan_migrator;
REVOKE ALL ON SCHEMA ordelan, ordelan_meta FROM PUBLIC;
GRANT USAGE ON SCHEMA ordelan TO ordelan_runtime;
SQL
if [[ "$fixture_mode" != --disposable-simulator-fixture ]]; then
  "$PG_BIN/psql" -X -v ON_ERROR_STOP=1 -c 'CREATE EXTENSION btree_gist' >/dev/null
fi
export DATABASE_MIGRATION_URL="postgresql://ordelan_migrator:synthetic-migrate@127.0.0.1:$PGPORT/ordelan_local"
export DATABASE_URL="postgresql://ordelan_runtime:synthetic-runtime@127.0.0.1:$PGPORT/ordelan_local"
node packages/database/src/migrate.mjs
fixture_db_ready=true
node apps/api/scripts/isolated-booking-host.mjs "$fixture_mode" "$d" >"$d/host.log" 2>&1 &
host=$!
for _ in $(seq 1 100); do
  [[ ! -f "$d/simulator-session.json" ]] || break
  kill -0 "$host"
  sleep .1
done
test -f "$d/simulator-session.json"
# Prove host-side TLS separately before running the installed app. The root
# path is not an API route; it must return a 404 without touching booking data.
origin=$(node -e '
  const { origin } = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
  if (!/^https:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(origin)) process.exit(1);
  process.stdout.write(origin);
' "$d/simulator-session.json")
status=$(curl --silent --noproxy '*' --cacert "$d/ca.pem" \
  --connect-timeout 3 --max-time 5 --output /dev/null --write-out '%{http_code}' "$origin/")
test "$status" = 404
printf '%s\n' 'Disposable runner verified host-side loopback HTTPS.'
provision() {
  local container
  container=$(xcrun simctl get_app_container "$device" "$bundle" data)
  python3 "$SUPPORT_DIR/provision-ios-simulator-booking.py" "${1:-$d/simulator-session.json}" "$container"
}
refresh_execution_session() {
  local session="$d/$1-session.json"
  test "$fixture_mode" = --disposable-simulator-execution-fixture
  test ! -e "$session"
  kill -USR2 "$host"
  for _ in $(seq 1 100); do
    [[ ! -f "$session" ]] || break
    kill -0 "$host"
    sleep .1
  done
  test -f "$session"
}
phase() {
  local method=$1
  local attempt log status
  for attempt in 1 2; do
    log="$d/$method.$attempt.log"
    if (cd apps/customer-mobile/ios &&
      xcodebuild -workspace Ordelan.xcworkspace -scheme SafetyHelpUITests -configuration Debug \
        -sdk iphonesimulator -destination "id=$device" -derivedDataPath "$d/build" -jobs 2 \
        -parallel-testing-enabled NO -only-testing:"SafetyHelpUITests/BookingPreviewUITests/$method" \
        CODE_SIGNING_ALLOWED=NO test-without-building
    ) 2>&1 | tee "$log"; then
      grep -Eq "^Test Case .* ${method}]' passed" "$log"
      return
    else
      status=$?
    fi
    # A started test can change the disposable booking state; never rerun it here.
    if [[ "$attempt" != 1 || "$status" != 65 ]] ||
      ! grep -Fq "Simulator device failed to launch $bundle.safety-help-ui-tests.xctrunner" "$log" ||
      ! grep -Fq 'BSErrorCodeDescription = Busy;' "$log" ||
      grep -q '^Test Case ' "$log"; then
      return "$status"
    fi
    printf 'Retrying %s after the simulator refused to launch the XCTest runner (Busy).\n' "$method" >&2
    sleep 2
  done
}
unique_booking_id() {
  "$PG_BIN/psql" -X -At -v ON_ERROR_STOP=1 <<'SQL'
SELECT booking.id
FROM ordelan.staging_requested_bookings booking
JOIN ordelan.staging_admission_records admission ON admission.booking_id = booking.id
JOIN ordelan.staging_booking_request_keys claim ON claim.booking_id = booking.id
WHERE (SELECT count(*) FROM ordelan.staging_requested_bookings) = 1
  AND (SELECT count(*) FROM ordelan.staging_booking_request_keys) = 1
  AND (SELECT count(*) FROM ordelan.staging_admission_records) = 1
  AND (SELECT count(*) FROM ordelan.staging_quotes) = 1
  AND (SELECT count(*) FROM ordelan.outbox_events) = 1;
SQL
}
provision
phase testRequestCommitsButAppShowsUncertainty
original_id=$(unique_booking_id)
[[ "$original_id" =~ ^[a-f0-9-]{36}$ ]]
provision
phase testRelaunchRecoversThePendingRequestAndReopensSameID
test "$(unique_booking_id)" = "$original_id"
printf 'Installed Customer quote, committed response loss, relaunch, same-ID replay and status passed at %s\n' "$SOURCE_SHA"

if [[ "$fixture_mode" != --disposable-simulator-fixture ]]; then
  if [[ "$partner_ui" = true ]]; then
    run_native_partner "$original_id"
  else
    NODE_EXTRA_CA_CERTS="$d/ca.pem" node "$SUPPORT_DIR/assign-known-synthetic-booking.mjs" \
      "$d/dispatch-operator-session.json" "$original_id"
  fi
  provision
  phase testRelaunchShowsCommittedAssignment
  assigned_id=$("$PG_BIN/psql" -X -At -v ON_ERROR_STOP=1 <<'SQL'
SELECT reservation.booking_id
FROM ordelan.synthetic_dispatch_reservations reservation
JOIN ordelan.staging_requested_bookings booking ON booking.id = reservation.booking_id
WHERE (SELECT count(*) FROM ordelan.synthetic_dispatch_offers) = 1
  AND (SELECT count(*) FROM ordelan.synthetic_dispatch_reservations) = 1
  AND (SELECT count(*) FROM ordelan.staging_requested_bookings) = 1
  AND (SELECT count(*) FROM ordelan.staging_admission_records) = 0
  AND (SELECT count(*) FROM ordelan.outbox_events) = 2;
SQL
  )
  test "$assigned_id" = "$original_id"
  printf 'Installed Customer read the one committed synthetic assignment at %s\n' "$SOURCE_SHA"
  if [[ "$partner_ui" = true ]]; then
    NODE_EXTRA_CA_CERTS="$d/ca.pem" node "$SUPPORT_DIR/native-partner-offer.mjs" verify-queue \
      "$d/dispatch-operator-session.json" "$d/simulator-session.json" "$original_id"
  fi
fi

if [[ "$fixture_mode" = --disposable-simulator-execution-fixture ]]; then
  refresh_execution_session partner-execution
  run_native_partner_execution "$d/partner-execution-session.json"
  refresh_execution_session customer-confirmation
  provision "$d/customer-confirmation-session.json"
  phase testRelaunchConfirmsCompletedTestVisit
  refresh_execution_session customer-final-read
  provision "$d/customer-final-read-session.json"
  phase testRelaunchShowsCompletedTestVisit
  finished_id=$("$PG_BIN/psql" -X -At -v ON_ERROR_STOP=1 <<'SQL'
SELECT h.booking_id FROM ordelan.synthetic_execution_history h
WHERE h.version = 7 AND h.status = 'COMPLETED'
  AND (SELECT count(*) FROM ordelan.synthetic_execution_history) = 5
  AND (SELECT count(*) FROM ordelan.synthetic_execution_commands) = 5
  AND (SELECT count(*) FROM ordelan.synthetic_dispatch_reservations) = 1
  AND (SELECT count(*) FROM ordelan.staging_requested_bookings) = 1
  AND (SELECT array_agg(sequence::int ORDER BY sequence) FROM ordelan.outbox_events WHERE aggregate_id = h.booking_id) = ARRAY[1,2,3,4,5,6,7];
SQL
  )
  test "$finished_id" = "$original_id"
  printf 'Installed Partner execution and Customer completion/relaunch retained the original synthetic booking at %s\n' "$SOURCE_SHA"
fi
