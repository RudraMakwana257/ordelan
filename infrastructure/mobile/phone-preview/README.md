# Private Android phone preview (supervised development only)

This is a preparation tool for the already approved synthetic booking-to-completion flow. It is not a release, not a standalone/offline APK, and not an authorization to serve a real customer. Keep the two generated Debug builds and fixture host private. Normal Customer and Partner entry points and package IDs must not change. Never commit the generated app configuration, native directories, credentials, certificate keys, local entries, or APKs.

## Prepare both roles

Use a fresh throwaway checkout of the reviewed source revision, installed from the pinned frozen lockfile. Use the Android SDK/JDK versions required by `android-test-apk.yml`, with the user's own local signing/debug setup. Stop if the actual platform/toolchain is unsupported. Choose a supervised session window before creating a short-lived private CA, keep its private key outside the checkout, and use the same public PEM certificate for both roles and the loopback fixture host. The leaf must have IP SAN `127.0.0.1` and be valid under that root; do not import a CA into the phone-wide store or disable certificate verification.

From the checkout root (replace the path with the **public** CA file):

```sh
node infrastructure/mobile/phone-preview/prepare-android.mjs customer /private/path/ca.pem --disposable-checkout
node infrastructure/mobile/phone-preview/prepare-android.mjs partner /private/path/ca.pem --disposable-checkout
```

The script deliberately makes local changes to this checkout. If it fails, discard this throwaway checkout rather than trying to reuse partially generated files. Build only `:app:assembleDebug`, in each app's generated `android` directory, using `./gradlew` or `gradlew.bat` as appropriate. Where supported, select `-PreactNativeArchitectures=arm64-v8a,x86_64` for the first phone/emulator preparation. Inspect each final APK with SDK `apksigner`, `aapt`/`apkanalyzer`: expected `in.ordelan.local.customer.phonetest` and `in.ordelan.local.partner.phonetest`, visible distinct Test names, actual signed Debug variant, runtime Metro port resources 8081/8082, private debug network config and exact embedded CA fingerprint. Do not use the stock release packaging script. A regenerated root requires a freshly prepared pair; do not install a stale root. No session payload is embedded in the APK.

The scoped PR compilation workflow builds and inspects each role on a standard runner with a disposable compile-only CA, then discards the APK. This is code/build evidence only: these independently generated roots and Debug packages are not the pair for the actual phone. No simulator or device is launched and no APK is published.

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

At the end, stop the private fixture and Metros, remove only the three reverse mappings associated with this session, and remove the two private Test apps if no further supervised test is planned. Discard the throwaway build checkout and temporary CA/session material. Do not remove stock apps or unrelated mappings.
