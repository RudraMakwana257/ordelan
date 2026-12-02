# Backend rules
Canonical specification: [docs/contracts.md](../docs/contracts.md).

## Mandatory
Authorize object and action server-side, validate schemas, use explicit commands and stable error codes; never trust client prices/status/roles. Idempotent retries and cursor pagination. Network calls outside locked transactions.

## Acceptance evidence
Cross-user denied tests, stale version conflict, generated SDK check.

If a requirement conflicts with the approved plan or security invariants, stop and ask Michael; founder approves contract/scope changes.

## Implementation enforcement
Route schemas define request/response, authorization, errors, expected version and idempotency. Reauthorize each resource and field, no mass assignment. Cursor pagination bounded. API clients generated; no server private imports into apps. Add backward-compatible changes and stable codes.
