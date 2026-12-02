# Git Workflow rules
Canonical specification: [CLAUDE.md](../CLAUDE.md).

## Mandatory
One task/owner/branch/PR; explicit path ownership, shared migration/contract single writer, no unmerged dependencies, no self merge. Founder approves scope and production.

## Acceptance evidence
PR includes doneWhen evidence, reviews resolved, actual preview/device result and merge order.

If a requirement conflicts with the approved plan or security invariants, stop and ask Michael; founder approves contract/scope changes.

## Implementation enforcement
Follow restored CLAUDE.md review and preview procedure. Fix older PR comments on original branch without changing current task status incorrectly; no self merge/force push. Document dependency approval and isolated migration tests. Founder applies production migration and promotion.
