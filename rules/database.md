# Database rules
Canonical specification: [docs/contracts.md](../docs/contracts.md).

## Mandatory
One migration owner; immutable merged migrations, additive expand-contract, least privilege, explicit FKs, indexes and constraints. No production data in dev. Money integer paise.

## Acceptance evidence
Real PostgreSQL migrations and grant tests; rollback compatibility and query plans.

If a requirement conflicts with the approved plan or security invariants, stop and ask Michael; founder approves contract/scope changes.

## Implementation enforcement
Use `docs/algorithms/concurrency.md` lock protocol. New table owner, FK/delete rules, grants and indexes in same reviewed migration. Add DB constraints for active assignment and schedule overlap, journal posting transaction. No destructive rollback; query plan and real DB tests. Schema and contract single owner.
