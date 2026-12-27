# Isolated execution and completion slice

Founder approval on December 20, 2026 is restricted to the synthetic execution
and completion flow on the same existing booking ID, not production or payment.
Acceptance: T08 and T19 only for the bounded test-only transition slice; extra
work and all live operational policies remain separately required.

The dispatch reservation is the prerequisite. The signed assigned synthetic
Partner may read `GET /v1/partners/me/jobs` (at most one job), and advance the
booking using `POST /v1/bookings/{bookingId}/en-route`, `/arrive`, `/start`, and
`/submit-completion`. Only the signed owning Customer may use
`POST /v1/bookings/{bookingId}/confirm-completion`. No generic status update.
Each command takes only `{bookingVersion}` plus an `Idempotency-Key` header
with the same bounds as the existing staging booking slice. The server selects
actor, status, and next version. A success returns HTTP 200 with
`{bookingId, version, status}`. The Partner read also includes service ID,
start/end UTC, with no address, customer ID, or earnings. Current Customer GET
adds the execution statuses; the original booking POST receipt remains
`REQUESTED` on replay. Fresh owner read is authoritative.

| Existing state            | Command            | Required actor | New state/version         |
| ------------------------- | ------------------ | -------------- | ------------------------- |
| ASSIGNED (2)              | en-route           | Partner        | EN_ROUTE (3)              |
| EN_ROUTE (3)              | arrive             | Partner        | ARRIVED (4)               |
| ARRIVED (4)               | start              | Partner        | IN_PROGRESS (5)           |
| IN_PROGRESS (5)           | submit-completion  | Partner        | AWAITING_CONFIRMATION (6) |
| AWAITING_CONFIRMATION (6) | confirm-completion | Customer       | COMPLETED (7)             |

A mismatched state or version returns `409 EXECUTION_CONFLICT`. Changed content
under the same actor/operation/key returns `409 IDEMPOTENCY_CONFLICT`; an exact
replay returns the original immutable receipt even after subsequent transitions.
The normal authentication, validation, not-found and unavailable envelopes apply.
The client must resolve a lost response by an explicit fresh read, not assume
success or start a new command automatically.

The isolated SQL schema is outside normal migrations. Claim the command first,
lock the existing admission guard, re-read the scoped reservation and current
history, append history and the same-booking outbox sequence, and finalize the
command atomically. Verify COMMIT before returning. Keep the original reservation
and booking key, never create another booking. Only the disposable runner selects
this schema and controller; default application routes remain unregistered.
The synthetic visit is exercised immediately, independent of the placeholder
slot date. This tests ordering and consent, not real arrival windows, duration,
location, material/extra approval, cancellation, support, payment or policy.
