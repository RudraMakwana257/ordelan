# Private Android phone preview (supervised development only)

This is a preparation tool for the already approved synthetic booking-to-completion flow. It is not a release, not a standalone/offline APK, and not an authorization to serve a real customer. Keep the two generated Debug builds and fixture host private. Normal Customer and Partner entry points and package IDs must not change. Never commit the generated app configuration, native directories, credentials, certificate keys, local entries, or APKs.

## Prepare a local fixture and both roles

For a non-root Linux/macOS PC with Bash, Node/pnpm, OpenSSL 3 and PostgreSQL 17 (including `btree_gist`) already available, the supervised launcher prepares a shared root/leaf before native builds and starts the existing isolated booking host afterwards. It does not install tools, touch ADB, run a device test, or operate a real service. On native Windows, stop and confirm a supported local setup first; do not assume WSL USB or loopback forwarding works.

The launcher checks `openssl version` before preparing or starting the fixture. If your OpenSSL 3 executable is outside `PATH` or another implementation comes first, set `ORDELAN_FIXTURE_OPENSSL` to the absolute path of your existing OpenSSL 3 executable. Set it in each operator shell used for `prepare` or `run`.

From the root of a fresh throwaway checkout at an independently reviewed full commit SHA, with frozen dependencies installed, replace the example value with that exact SHA:

```sh
REVIEWED_SHA='REPLACE_WITH_REVIEWED_FULL_COMMIT_SHA'
bash infrastructure/mobile/phone-preview/run-phone-fixture.sh prepare "$REVIEWED_SHA"
```

Record the printed private directory as `FIXTURE_DIR` and use its public `ca.pem` for both builds below. The root is valid for one day; the root signing key is discarded immediately after issuing the single loopback leaf. Keep the leaf key and directory private and outside the checkout. The prepare command does not start PostgreSQL, sign a session, or make a booking.

Use a fresh throwaway checkout of the reviewed source revision, installed from the pinned frozen lockfile. Use the Android SDK/JDK versions required by `android-test-apk.yml`, with the user's own local signing/debug setup. Stop if the actual platform/toolchain is unsupported. Choose a supervised session window before creating a short-lived private CA, keep its private key outside the checkout, and use the same public PEM certificate for both roles and the loopback fixture host. The leaf must have IP SAN `127.0.0.1` and be valid under that root; do not import a CA into the phone-wide store or disable certificate verification.

From the checkout root (replace the example `FIXTURE_DIR` assignment with the exact printed path):

```sh
FIXTURE_DIR='/absolute/path/to/printed-private-directory'
node infrastructure/mobile/phone-preview/prepare-android.mjs customer "$FIXTURE_DIR/ca.pem" --disposable-checkout
node infrastructure/mobile/phone-preview/prepare-android.mjs partner "$FIXTURE_DIR/ca.pem" --disposable-checkout
```

The script deliberately makes local changes to this checkout. If it fails, discard this throwaway checkout rather than trying to reuse partially generated files. Build only `:app:assembleDebug`, in each app's generated `android` directory, using `./gradlew` or `gradlew.bat` as appropriate. Where supported, select `-PreactNativeArchitectures=arm64-v8a,x86_64` for the first phone/emulator preparation. Inspect each final APK with SDK `apksigner`, `aapt`/`apkanalyzer`: expected `in.ordelan.local.customer.phonetest` and `in.ordelan.local.partner.phonetest`, visible distinct Test names, actual signed Debug variant, runtime Metro port resources 8081/8082, private debug network config and exact embedded CA fingerprint. Do not use the stock release packaging script. A regenerated root requires a freshly prepared pair; do not install a stale root. No session payload is embedded in the APK.

The scoped PR compilation workflow builds and inspects each role on a standard runner with a disposable compile-only CA, then discards the APK. This is code/build evidence only: these independently generated roots and Debug packages are not the pair for the actual phone. No simulator or device is launched and no APK is published.

## Start the local synthetic host (after both builds)

Use an unused local PostgreSQL port from 49152–65535, distinct from Metro. In one operator terminal at the checkout root, set the exact same `REVIEWED_SHA` and `FIXTURE_DIR` as above if using a new shell. Replace the example `PG_BIN` with the absolute local PostgreSQL 17 bin directory and choose an unused `PG_PORT` (the example is 54682). Export `PG_BIN` separately so it remains available for later shutdown checks in that shell:

```sh
export PG_BIN='/absolute/path/to/postgresql17/bin'
PG_PORT=54682
bash infrastructure/mobile/phone-preview/run-phone-fixture.sh run "$REVIEWED_SHA" "$FIXTURE_DIR" "$PG_PORT"
```

This command accepts only the fresh directory from the prepare step, builds the reviewed API, initializes a fresh loopback-only cluster with random bootstrap/migrator/runtime credentials, applies the existing migrations, starts the existing signed synthetic execution fixture, and verifies a direct host-side HTTPS 404 without disabling TLS. It never accepts a preexisting database or production connection string. The separate Android builds, fixture and operator terminal must remain on the same supervised PC. The launcher prints only the local origin and private filenames; keep the terminal open. A host-side 404 is not phone acceptance. If the fixture cannot start, stop and follow the retained-directory shutdown guidance below before discarding it; never rerun against the same database or hide a failed/recovery case by resetting it.

The issuer creates short-lived actor sessions only after the API build, database and server startup. Use a second terminal at the same checkout root for the USB handoff below and founder-operated dispatch. Assign `FIXTURE_DIR` again in that shell to the exact printed private directory before running the commands. After the Customer shows the first committed test booking ID, explicitly select that ID in the signed founder queue using the existing script (replace both example values with the exact private directory and visible ID):

```sh
FIXTURE_DIR='/absolute/path/to/printed-private-directory'
BOOKING_ID='REPLACE_WITH_COMMITTED_BOOKING_ID'
NODE_EXTRA_CA_CERTS="$FIXTURE_DIR/ca.pem" node infrastructure/mobile/booking-preview/native-partner-offer.mjs prepare \
  "$FIXTURE_DIR/dispatch-operator-session.json" "$FIXTURE_DIR/simulator-session.json" \
  "$BOOKING_ID" "$FIXTURE_DIR/partner-session.json"
```

This is a signed scripted founder queue, not the founder browser interface. Stage only `partner-session.json` into the Partner app, never the founder operator file. After Partner accepts and Customer reads assignment on the same ID, run the existing script with `verify` instead of `prepare` and omit the final output path. In the launcher terminal request the exact next phase only after the prior committed same-ID step: `partner-execution`, `customer-confirmation`, then `customer-final-read`. The launcher issues each private filename once using the same running fixture. It does not send mutations, stage input or automatically advance the phone. Enter `stop` when finished; clean shutdown discards the dedicated one-use fixture directory. On error it retains the private directory for deliberate inspection/disposal; do not reuse it. If the database status is unknown or shutdown fails, leave the retained directory and use the same local account and PostgreSQL 17 bin directory. In the terminal used for inspection, assign all three variables explicitly (again if using a different terminal). Replace the examples with the same PostgreSQL 17 bin directory, the retained private directory, and the exact PostgreSQL port supplied to the run command or printed in the warning (not the HTTPS or Metro port). Inspect both the disposable data directory and listeners:

```sh
PG_BIN='/absolute/path/to/postgresql17/bin'
FIXTURE_DIR='/absolute/path/to/retained-private-directory'
PG_PORT=54682
"$PG_BIN/pg_ctl" -D "$FIXTURE_DIR/db" status
lsof -nP -iTCP:"$PG_PORT" -sTCP:LISTEN
```

If the status identifies the running postmaster of this exact disposable data directory, confirm its PID belongs to the printed listener if one exists, then stop only that cluster with `"$PG_BIN/pg_ctl" -D "$FIXTURE_DIR/db" -m fast -w stop`. Repeat both checks. Never kill an arbitrary PID or another server just because it uses the printed port.

Before discarding the directory, status must report no server and the listener check must show no remaining listener. These alone are insufficient during an interrupted startup before the PID file or listener is created: wait for the startup attempt to settle and inspect the local account's PostgreSQL processes (for example, `ps -u "$(id -un)" -o pid=,args=`) for the exact private data directory, then repeat the checks. Also confirm the fixture API process for that directory is stopped. If a command is unavailable, visibility is incomplete, a listener/process remains, or ownership or shutdown cannot be confirmed, retain the directory and ask the local supervisor to resolve it; do not delete it or restart the fixture.

## USB operator handoff

Connect the approved Android device and select its exact ADB serial. Verify the corresponding Debug packages are installed and not the stock apps. Start two Metro processes bound to the PC loopback, from their respective app directories; configure Customer 8081 and Partner 8082. Use only private USB reverse mappings for those ports and the distinct HTTPS fixture port. Confirm actual app role entry, port and HTTPS reachability; no public tunnel, broad cleartext setting, or production endpoint. A Metro-assisted run is not standalone evidence.

The app-owned native module consumes a single role-bound handoff from `noBackupFilesDir`; it deletes the claimed file before checking transport or exposing any session to JavaScript. A probe-only handoff and a session handoff are mutually exclusive. The native Android OkHttp probe uses the platform TLS and hostname checks with redirects, cookies, authentication, caching and proxying disabled; it accepts only a direct 404 at the exact loopback origin. The private Debug React Native API transport also disables redirects and proxying instead of relying on the fetch polyfill’s redirect flag. The private CA is the sole HTTPS trust anchor in these disposable configurations. Do not directly edit AsyncStorage or use a simulator manifest. For a credential-free preflight, with the fixture listening on its verified explicit HTTPS loopback port:

```sh
node infrastructure/mobile/phone-preview/stage-android-input.mjs customer SERIAL probe https://127.0.0.1:PORT
node infrastructure/mobile/phone-preview/stage-android-input.mjs partner SERIAL probe https://127.0.0.1:PORT
```

Cold-launch the respective test apps, observe the redacted `Ordelan private customer: HTTPS preflight 404 (probe)` / `partner` markers from the actual app, and stop if unavailable. A host-only curl is not proof. The probe-only handoff cannot open a session. After its successful launch, stage just the corresponding fresh owner-private synthetic session file before the next launch; it includes its own origin and requires its own direct HTTPS preflight. Each staging call force-stops only the exact private test package. The operator must never provide a founder token to either phone app. Only the issued synthetic customer/partner raw fixture files from the running isolated fixture are valid; the signed fixture API remains authoritative. Never copy real credentials or pass a bearer in an argument.

```sh
node infrastructure/mobile/phone-preview/stage-android-input.mjs customer SERIAL session /private/path/simulator-session.json
```

Use the equivalent Partner commands with the correctly issued Partner session after verified founder dispatch. The app rechecks credential-free TLS on every staged session handoff before exposing its bearer to JavaScript. A failed preflight consumes the handoff without initializing a session; the operator must explicitly stage a still-valid session again. The first private workflow is a clean request (no forced lost response); initial Customer → verified founder selects the exact committed ID → Partner accepts → re-provision the original still-valid Customer session and relaunch/read assignment on the same ID. Completion adds the three fresh handoffs in the existing isolated runner order: Partner execution → Customer confirmation → Customer final read. Keep the same running fixture and signed actor/scope. Never reset app data or restart the fixture to hide a recovery failure. On expiry, TLS failure, malformed input, or interrupted consumption, stop. Staging never overwrites a pending handoff. If an abandoned input blocks a new handoff, explicitly discard only that role’s pending input (`node infrastructure/mobile/phone-preview/stage-android-input.mjs customer SERIAL discard`, or equivalent Partner command); this force-stops the private package and removes only its handoff and staging temporary files while preserving all booking recovery storage. All real-device acceptance remains unverified until supervised observation; no automatic dialer, real bookings, notifications, payments, or public release.

At the end, stop the private fixture and Metros, remove only the three reverse mappings associated with this session, and remove the two private Test apps if no further supervised test is planned. After confirming the private fixture has shut down, discard the throwaway build checkout and temporary CA/session material. If it retained a directory after failure, follow the shutdown guidance above before removing it or its material. Do not remove stock apps or unrelated mappings.
