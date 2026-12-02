# Frontend rules
Canonical specification: [docs/security-quality.md](../docs/security-quality.md).

## Mandatory
Use generated SDK, TanStack Query, accessible UI, safe rendering, no privileged DB client, no exposed secret. Handle pending/error/denied/empty states, actual preview URL.

## Acceptance evidence
Playwright core and negative flows; keyboard and responsive tests.

If a requirement conflicts with the approved plan or security invariants, stop and ask Michael; founder approves contract/scope changes.

## Implementation enforcement
Use approved UI tokens and accessible headless components; server data through generated SDK. No raw HTML from users/models. Handle mutation pending/failed, stale version, safe cache invalidation, responsive keyboard and focus behavior. Public marketing and admin remain separate deploys.
