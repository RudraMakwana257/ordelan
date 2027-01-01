#!/usr/bin/env bash
# Exercise prepare in a throwaway checkout without PostgreSQL or a phone.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd -P)
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
launcher=infrastructure/mobile/phone-preview/run-phone-fixture.sh
checkout="$scratch/checkout"
mkdir -p "$checkout/$(dirname "$launcher")" "$scratch/fixtures" \
  "$scratch/path" "$scratch/selected tool"
cp "$here/run-phone-fixture.sh" "$checkout/$launcher"
cd "$checkout"
git init -q
git add -- "$launcher"
git -c user.name=Fixture -c user.email=fixture@example.invalid -c commit.gpgsign=false \
  commit -qm 'Synthetic fixture launcher test'
sha=$(git rev-parse HEAD)

export TMPDIR="$scratch/fixtures"
export ORDELAN_TEST_REAL_OPENSSL ORDELAN_TEST_OPENSSL_CALLS="$scratch/openssl-calls"
if ! ORDELAN_TEST_REAL_OPENSSL=$(command -v "${ORDELAN_FIXTURE_OPENSSL:-openssl}") ||
   ! openssl_version=$("$ORDELAN_TEST_REAL_OPENSSL" version 2>/dev/null) ||
   [[ "$openssl_version" != 'OpenSSL 3.'* ]]; then
  printf '%s\n' 'OpenSSL 3 is required for this test. Set ORDELAN_FIXTURE_OPENSSL to its executable.' >&2
  exit 1
fi
cat > "$scratch/path/openssl" <<'SH'
#!/bin/sh
printf '%s\n' 'LibreSSL synthetic stub'
SH
cat > "$scratch/selected tool/openssl" <<'SH'
#!/bin/sh
printf '%s\n' "$1" >> "$ORDELAN_TEST_OPENSSL_CALLS"
case "$1:${3:-}" in
  req:-x509) stage=root ;;
  req:*) stage=leaf ;;
  x509:*) stage=sign ;;
  *) stage= ;;
esac
if [ -n "${ORDELAN_TEST_FAIL_STAGE:-}" ] && [ "$stage" = "$ORDELAN_TEST_FAIL_STAGE" ]; then
  printf '%s\n' 'Synthetic private OpenSSL output' >&2
  exit 1
fi
exec "$ORDELAN_TEST_REAL_OPENSSL" "$@"
SH
chmod 700 "$scratch/path/openssl" "$scratch/selected tool/openssl"

if PATH="$scratch/path:$PATH" ORDELAN_FIXTURE_OPENSSL= \
  bash "$launcher" prepare "$sha" > "$scratch/rejected" 2>&1; then
  printf '%s\n' 'Unsupported OpenSSL unexpectedly passed.' >&2
  exit 1
fi
grep -qF 'OpenSSL 3 is required' "$scratch/rejected"
test -z "$(ls -A "$TMPDIR")"

for stage in root leaf sign; do
  case "$stage" in
    root) expected='Could not generate the private fixture CA.' ;;
    leaf) expected='Could not generate the private fixture leaf key and request.' ;;
    sign) expected='Could not sign the private fixture leaf certificate.' ;;
  esac
  if PATH="$scratch/path:$PATH" ORDELAN_FIXTURE_OPENSSL="$scratch/selected tool/openssl" \
    ORDELAN_TEST_FAIL_STAGE="$stage" bash "$launcher" prepare "$sha" \
      > "$scratch/failed-out" 2> "$scratch/failed-error"; then
    printf '%s\n' "The synthetic $stage failure unexpectedly passed." >&2
    exit 1
  fi
  test "$(cat "$scratch/failed-error")" = "$expected"
  test ! -s "$scratch/failed-out"
  test -z "$(ls -A "$TMPDIR")"
done
: > "$ORDELAN_TEST_OPENSSL_CALLS"

PATH="$scratch/path:$PATH" ORDELAN_FIXTURE_OPENSSL="$scratch/selected tool/openssl" \
  bash "$launcher" prepare "$sha" > "$scratch/accepted"
test "$(cat "$ORDELAN_TEST_OPENSSL_CALLS")" = $'version\nreq\nreq\nx509'
fixture=$(sed -n 's/^Private fixture directory: //p' "$scratch/accepted")
test -d "$fixture"
test "$(cat "$fixture/source-sha")" = "$sha"
test ! -e "$fixture/ca.key"
"$ORDELAN_TEST_REAL_OPENSSL" verify -no-CApath -no-CAstore -CAfile "$fixture/ca.pem" \
  -verify_ip 127.0.0.1 -purpose sslserver "$fixture/cert.pem"
if "$ORDELAN_TEST_REAL_OPENSSL" verify -no-CApath -no-CAstore -CAfile "$fixture/ca.pem" \
  -verify_ip 127.0.0.2 -purpose sslserver "$fixture/cert.pem" >/dev/null 2>&1; then
  printf '%s\n' 'The fixture certificate unexpectedly verified for the wrong IP.' >&2
  exit 1
fi
# Exercise run preflight with a pseudo-terminal and a PostgreSQL version stub.
# The fixture must stop before any database or phone work.
mkdir "$scratch/postgres"
cat > "$scratch/postgres/postgres" <<'SH'
#!/bin/sh
[ "$1" = --version ] || exit 1
printf '%s\n' 'postgres (PostgreSQL) 17.0'
SH
chmod 700 "$scratch/postgres/postgres"
cp "$fixture/key.pem" "$scratch/plain-key.pem"
"$ORDELAN_TEST_REAL_OPENSSL" pkcs8 -topk8 -in "$scratch/plain-key.pem" \
  -passout pass:synthetic-test-only -out "$scratch/encrypted-key.pem"
"$ORDELAN_TEST_REAL_OPENSSL" genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 \
  -out "$scratch/unrelated-key.pem" 2>/dev/null

PG_BIN="$scratch/postgres" python3 - "$launcher" "$sha" "$fixture" "$scratch" <<'PY'
import os
from pathlib import Path
import pty
import shutil
import subprocess
import sys

launcher, sha, fixture, scratch = sys.argv[1:]
key = Path(fixture, "key.pem")

for name, expected in (
    ("plain-key.pem", "Install the reviewed frozen monorepo dependencies first."),
    ("encrypted-key.pem", "Could not read the fixture leaf private key."),
    ("unrelated-key.pem", "Fixture leaf and private key do not match."),
):
    shutil.copyfile(Path(scratch, name), key)
    master, terminal = pty.openpty()
    try:
        result = subprocess.run(
            ["bash", launcher, "run", sha, fixture, "49152"],
            stdin=terminal,
            capture_output=True,
            text=True,
            timeout=10,
        )
    finally:
        os.close(terminal)
        os.close(master)
    assert result.returncode == 1, result.returncode
    assert result.stdout == "", result.stdout
    assert result.stderr.strip() == expected, result.stderr
    assert not Path(fixture, "used").exists()
PY
printf '%s\n' 'Private phone fixture preparation and key preflight verified without a device.'
node --test "$here/prepare-android.test.mjs"
