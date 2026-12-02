# Algorithms rules
Canonical specification: [docs/assignment.md](../docs/assignment.md).

## Mandatory
Deterministic eligibility before ranking; version weights; no double-counting fairness; report eligibility, opportunities, earnings and lost race separately. Do not penalize voluntary rejection. No AI ranking.

## Acceptance evidence
Property tests and seeded fairness simulation; document baseline and limitations.

If a requirement conflicts with the approved plan or security invariants, stop and ask Michael; founder approves contract/scope changes.

## Implementation enforcement
Use stable demand episode dedup, one pending offer cap, fairness counters and actual outcome diagnostics. Record score/version/reason. No arbitrary aging bonus twice, no decline/lost-race penalty. Simulation fixed seeds and value bands; founder approves weights before publish.
