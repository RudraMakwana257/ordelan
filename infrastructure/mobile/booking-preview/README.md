# Isolated installed iOS booking check

This draft check is separate from the stock app launch workflow. It prebuilds a
Debug-only Customer app in a disposable macOS Actions job and uses Metro on
loopback. The API routes, PostgreSQL, and signed identity are synthetic and
loopback-only. There is no deployment, external sign-in, payment or real dispatch.

The test opens the service, reads the server quote, requests it, and deliberately
withholds the first successful response after the database commits. It asserts
that the app shows uncertainty, then relaunches and retries the saved attempt.
A read must return the original receipt with a visit that is still not
confirmed. The disposable database must keep exactly one quote, booking,
admission, request-key claim and outbox event and the same ID in both recovery phases.

A temporary certificate authority is trusted only inside the new simulator.
The token is passed in an owner-only file into that simulator app's private
storage, consumed by the Debug fixture, and not bundled or logged. The script
stops the database and API, removes the logs, key, seed, and temporary app
entry, and deletes the simulator. No app, database or test results are uploaded
by this workflow. Do not run against a physical device or a shared database.

The preview writes a local hold before every request send. The normal recovery
test observes the dropped-response failure before termination, which lets the
app save permission to retry the same key. If the process stops earlier, or the
app cannot save the outcome, a surviving hold is not permission to send again.
The screen stops both Retry and fresh booking until the outcome can be checked.
Failed hosted runs are discard-only: do not try to replay or reconcile their
unresolved requests. If database setup completed, cleanup attempts a read-only
snapshot of aggregate row counts before destroying the fixture. Use these
counts to diagnose failure, not to reopen a particular booking or mark the check
as passed. Start the next run with a newly seeded simulator and database.

## Opt-in synthetic dispatch

The installed Customer check can opt in with
`ORDELAN_ENABLE_SYNTHETIC_DISPATCH=yes`. Only the disposable host then provisions
the extra schema and routes. After both ordinary recovery phases pass, an
operator script uses the verified synthetic founder and Partner sessions to
offer and accept the same booking. One more Customer relaunch checks status on
that same ID and must render **Test visit confirmed** only after a fresh read.
The operator exercises the Partner API, not an installed Partner app.

The operator's short-lived sessions stay in a private runner file, never in the
app bundle, simulator storage, or logs. The isolated PostgreSQL check separately
proves that an owner read stays requested before commit, a forced write failure
rolls back the reservation, and the original POST receipt stays immutable. No
schema changes are added to normal migration history.

### Test-only Partner offer screen

The visual-review Partner screen is isolated in
`apps/partner-mobile/test-preview`. Its entry is not reachable from the stock
Partner entry. The dedicated **Isolated iOS Partner offer preview** workflow
selects the test entry only in a disposable checkout and restores both original
manifests on exit. It installs both apps on a freshly created simulator and
trusts only the runner's temporary HTTPS fixture root there.

After the Customer has a committed synthetic request, the harness uses the
signed founder session to create the offer and verifies it is visible to the
one intended signed Partner. The installed Partner test must open the offer and
tap **Accept test offer**; no host script calls the accept endpoint in this
mode. The harness then checks the Partner inbox is empty (which on its own
would not prove acceptance), the Customer API returned ASSIGNED for the original
booking ID, and the installed Customer app reopened the same committed status.
The existing reservation and outbox cardinality checks still apply.

The Partner screen shows fixture time in IST and does not invent earnings or a
customer location. An ambiguous submission remains uncertain until the tester
explicitly retries the same action using its captured offer version and key.
There is no automatic or across-process replay. Neither app receives Partner
fixture auth in a normal build. There are no provider accounts, real bookings,
payment, notifications or deployments. The five locale drafts still require
human language review. Android JavaScript packaging is not installed-device
evidence; the installed Partner run above is iOS simulator evidence only.

Linux checks that do not require Xcode:
`node --test apps/partner-mobile/test-preview/*.test.mjs` and
`pnpm --filter @ordelan/partner-mobile exec tsc --project tsconfig.test-preview.json`.

### Opt-in synthetic execution and Customer completion

With the existing dispatch and Partner UI flags, the disposable runner additionally
accepts `ORDELAN_ENABLE_SYNTHETIC_EXECUTION=yes`. Only this mode creates the
execution tables and registers the five explicit execution commands, scoped to
the same original synthetic booking and assigned Partner. The signed Partner
can mark en route, arrived, work started, and request completion; only the signed
owning Customer can confirm completion. Each transition checks the expected
booking version, reauthorizes the actor, persists an immutable history entry and
outbox event, and returns the same receipt on a same-key retry. A fresh owner
read, not a tap or mutation receipt, tells the Customer the current state.
The fixture retains its original request receipt and reservation. It does not
implement real visit timing rules, cancellation, extra work, payments, support
intake, or public deployment. The UI copy is draft in all five locales.

The combined simulator workflow explicitly provisions a newly signed disposable
Partner session after verifying assignment, exercises the four Partner actions,
then uses independently renewed Customer sessions to confirm and reopen completion.
Each of the three handoff stages receives its own 20-minute credential for the same
fixture actor through private, bounded runner-to-host signalling, with no network
refresh route and no change to the booking, recovery scope or database. A failed
run is still discard-only. Its database
assertion requires the original booking ID, exactly five execution history entries
and seven ordered aggregate events. The test uses no real visits, physical phone
or provider account. Do not interpret fixture completion as real payment or field
readiness.
