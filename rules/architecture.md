# Architecture rules
Canonical specification: [docs/architecture.md](../docs/architecture.md).

## Mandatory
Enforce public module interfaces, domain independence, no circular imports or cross-module private repository access. Use local transactions for critical consistency and durable events for side effects. Do not add microservices, queues or providers without measured need and approved ADR.

## Acceptance evidence
Boundary lint and dependency graph; simulate provider failure without affecting unrelated bookings.

If a requirement conflicts with the approved plan or security invariants, stop and ask Michael; founder approves contract/scope changes.

## Implementation enforcement
Read `docs/architecture/module-boundaries.md`. Enforce allowed imports in CI and record ADR for new boundary. Disable/drain a feature before removing code or schema; preserve history. No circular module imports, shared mutable global state, or direct cross-owner repositories.
