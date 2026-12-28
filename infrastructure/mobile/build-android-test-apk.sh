#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 1 ]]; then
  printf 'Usage: bash %s {customer-mobile|partner-mobile}\n' "$0" >&2
  exit 2
fi
case "$1" in
  customer-mobile) app_id=in.ordelan.local.customer ;;
  partner-mobile) app_id=in.ordelan.local.partner ;;
  *) printf 'Only customer-mobile and partner-mobile are local test apps.\n' >&2; exit 2 ;;
esac

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tools="${ANDROID_HOME:?Set ANDROID_HOME to the Android SDK}/build-tools/37.0.0"
test -x "$tools/apksigner"
test -x "$tools/aapt"
cd "$root/apps/$1"
if [[ -e android || -L android ]]; then
  printf 'Use a fresh checkout without a generated android directory.\n' >&2
  exit 1
fi

export EXPO_NO_TELEMETRY=1 EXPO_OFFLINE=1
pnpm exec expo prebuild --platform android --no-install
cd android
./gradlew --no-daemon --console=plain :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64

apk=app/build/outputs/apk/release/app-release.apk
test -s "$apk"
report=$(mktemp -d "${TMPDIR:-/tmp}/ordelan-apk.XXXXXX")
trap 'rm -rf -- "$report"' EXIT
"$tools/apksigner" verify "$apk"
"$tools/aapt" dump badging "$apk" > "$report/badging"
grep -Fq "package: name='$app_id' " "$report/badging"
if grep -Eq '^application-debuggable[[:space:]]*$' "$report/badging"; then
  printf 'Stock Android test APK must not be debuggable.\n' >&2
  exit 1
fi
test "$(unzip -p "$apk" assets/index.android.bundle | wc -c)" -gt 0
zipinfo -1 "$apk" > "$report/entries"
grep -q '^lib/arm64-v8a/.*\.so$' "$report/entries"
grep -q '^lib/x86_64/.*\.so$' "$report/entries"

printf 'Source SHA: %s\n' "$(git -C "$root" rev-parse HEAD)"
printf 'Local test APK: %s/%s\n' "$PWD" "$apk"
if command -v sha256sum >/dev/null; then
  sha256sum "$apk"
else
  shasum -a 256 "$apk"
fi
