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
