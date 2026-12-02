# Coding rules
Canonical specification: [AGENTS.md](../AGENTS.md).

## Mandatory
Strict TypeScript, explicit domain names, no unsafe any/casts, parameterized inputs, small cohesive functions, no speculative abstractions. Use shared canonical contracts and deterministic pure business rules. Log safe context and preserve errors.

## Acceptance evidence
Lint/typecheck/format, focused unit tests and reviewer confirms no duplicated policy.

If a requirement conflicts with the approved plan or security invariants, stop and ask Michael; founder approves contract/scope changes.

## Implementation enforcement
Use domain value objects for paise, IDs and ranges where invariants justify; pure functions for calculation. No magic thresholds; version config. Handle errors explicitly; no broad catch-and-ignore. Dependencies require reason, license and vulnerability review. Keep functions and files cohesive, not arbitrary size quotas.
