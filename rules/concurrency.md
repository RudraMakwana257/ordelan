# Concurrency rules
Canonical specification: [docs/assignment.md](../docs/assignment.md).

## Mandatory
Use consistent lock order, transaction and DB uniqueness/exclusion constraints; check offer expiry after locks, generation and idempotency hash. All admin/worker paths use same commands.

## Acceptance evidence
Independent DB connections: simultaneous accept, overlapping slot, cancel/expire race, retries and crash recovery.

If a requirement conflicts with the approved plan or security invariants, stop and ask Michael; founder approves contract/scope changes.

## Implementation enforcement
Read `docs/algorithms/concurrency.md` and `allocation-fairness.md`. Policy shared/exclusive guards precede booking and partner guards; fenced lease required on dispatch mutations; offer holds released atomically. Use real independent connections and barriers. External unknown outcomes reconcile, never blind retry.
