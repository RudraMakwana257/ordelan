# Devops rules
Canonical specification: [docs/architecture.md](../docs/architecture.md).

## Mandatory
Separate environments and secrets, reproducible builds, founder promotion, health and queue monitoring, backups and restore, backward-compatible rollback. No production access for agents.

## Acceptance evidence
CI, merged preview, recovery drill and deployment runbook.

If a requirement conflicts with the approved plan or security invariants, stop and ask Michael; founder approves contract/scope changes.

## Implementation enforcement
Read `docs/devops/operations-runbooks.md`. Define measured resource/connection budget, separate AI concurrency, health and SLO alerts, restore drill, immutable release SHA and backward compatibility. Founder controls production. No guaranteed uptime or zero costs.
