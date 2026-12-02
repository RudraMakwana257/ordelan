# Mobile rules
Canonical specification: [docs/security-quality.md](../docs/security-quality.md).

## Mandatory
Separate apps, shared design and contracts; secure session storage, offline read cache and explicit pending state; no false success or silent replay of stale commands. Preserve older API compatibility.

## Acceptance evidence
Maestro or device evidence on both apps, reconnect and low-end Android tests.

If a requirement conflicts with the approved plan or security invariants, stop and ask Michael; founder approves contract/scope changes.

## Implementation enforcement
Read customer/partner screen specs. SecureStore for secrets after validation; clear private cache on logout/assignment end. Poll authoritative state with push invalidation. Never replay stale accept/quote/payment/completion blindly; reconnect and revalidate. Verify deep links and low-end real device.
