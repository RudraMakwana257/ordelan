# Start here

Ordelan is an India-first home-services pilot in development. This repository
contains the application and its operating and engineering plans. Ordelan is a
working brand pending the [registration and legal gates](docs/decisions/ADR-002-brand-and-domain.md).

1. Read [the delivery plan](docs/plan.md), [project scope](docs/project.md), and [binding engineering rules](AGENTS.md).
2. Start with the [Gate A desk review](docs/operations/gate-a-desk-review.md) and [facilitator guide](docs/design/gate-a-session-guide.md). The prototype uses synthetic data. Field acceptance is still open; the founder authorized Gate B foundation work to proceed while field verification is deferred.
3. Use the [acceptance matrix](docs/testing/acceptance-matrix.md) and [installed-device Safety Help card](docs/testing/mobile-safety-device-checks.md) to distinguish automated evidence from human and physical-device checks. Do not enable intake or publish the example terms.

## JSM HQ + Codex

Follow the current [JSM HQ README](https://github.com/jsmastery-pro/jsm-hq) and its setup checklist. From the application git repo with a GitHub remote, the documented command is:

```sh
npx @therealjsmastery/jsm-hq@latest
```

Review the package/version before running; pin the validated version for reproducibility. In HQ select Codex for Michael, Dwight and Jim; ensure role instructions are supplied from `agents/` and root `AGENTS.md` is visible in each checkout. Actual import/configuration UI may differ by HQ version; verify rather than assume automatic discovery. Use the setup checklist for Docker sandbox and GitHub/auth prerequisites. Founder provisions accounts/credentials through approved mechanisms, never chat. Disable automatic export to `docs/plan.md`. Start team only after repository and roles verified.

## First message to Michael (copy verbatim)

Read AGENTS.md, CLAUDE.md, agents/michael.md, docs/project.md, docs/plan.md and docs/decisions.md. Review linked specifications and rules for Phase 0. Identify only unresolved decisions blocking setup, verify current HQ capabilities and stable compatible dependencies from official docs, and propose minimal local/preview infrastructure and costs. Do not write application code. Use approved delivery gates A–F; first record Gate A operating/prototype decisions, then create the Gate B foundation board with one setup developer lane. Obtain only still-required decisions or spending approval. Each task must list exact permitted files, prerequisites, relevant project sections and observable doneWhen checks. Do not invent tools, keys, costs or test results. Do not merge as part of this planning assignment, deploy production, or change approved scope. Report actual evidence and merge order.

## What to review first

Assignment and concurrency (`docs/assignment.md`), financial assumptions (`docs/business/financial-workflows.md`), admin/AI (`docs/admin-ai.md`) and launch blockers (`docs/decisions.md`). Founder approval still governs scope, spending, policy, and production promotion. A founder-authorized maintainer may merge eligible PRs, including their own, after exact-head CodeRabbit review, resolution of valid findings, applicable tests, green CI, and branch protections. Follow [the binding merge rules](AGENTS.md#workflow). HQ manages task status; the plan is not an automatically generated task board. Use actual preview/dev-build evidence for each gate.

## Architecture and setup checks

Before Michael starts, review `docs/requirements-traceability.md` and `docs/project.md` §15, particularly concurrency, pending offer cap, finance restrictions and actual provider/legal gates. In Phase 0 verify current HQ install/agent configuration and package compatibility; run only approved commands. Do not create runtime accounts or spend before approval.

## Revised starting point

Read [ADR-001](docs/decisions/ADR-001-lean-pilot.md) and [plan](docs/plan.md) first. Founder approved the architecture-audit changes; do not request that same scope approval again. Gates govern sequence, with original Phase IDs retained for task traceability. Establish service operating scope and observe five prototypes before broad implementation. No runtime AI, weighted ranking or full admin inventory needed for pilot. Actual numerical policies, spend and release approvals remain separate.
