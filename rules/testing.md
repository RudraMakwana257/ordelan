# Testing rules
Canonical specification: [docs/security-quality.md](../docs/security-quality.md).

## Mandatory
Test positive and failure paths, real DB constraints, property tests, end-to-end flows. Never disable tests or claim execution without evidence. Mocks only in dev/test.

## Acceptance evidence
PR records exact command, commit, results and known gaps; critical defects block release.

If a requirement conflicts with the approved plan or security invariants, stop and ask Michael; founder approves contract/scope changes.

## Implementation enforcement
Use `docs/testing/acceptance-matrix.md` and traceability. Each evidence record includes commit, exact command/environment/seed/results and blockers. Property tests + independent DB concurrency + real apps. Mocks cannot prove DB or provider integrity. Critical defects block launch.
