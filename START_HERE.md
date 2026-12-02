# Start here — founder setup
This ZIP is a documentation baseline, not application code. Extract its contents into the root of a new or approved existing application repo. Do not overwrite an existing project without reviewing diffs. Read `docs/decisions.md`, `docs/decisions/ADR-002-brand-and-domain.md`, `docs/project.md` and `docs/plan.md`; approve or amend the proposed defaults. **Ordelan** is a working brand pending its documented registration and legal gates, not a claim of trademark ownership. Commit documentation on main before starting the agent team.

## JSM HQ + Codex
Follow the current [JSM HQ README](https://github.com/jsmastery-pro/jsm-hq) and its setup checklist. From the application git repo with a GitHub remote, the documented command is:
```sh
npx @therealjsmastery/jsm-hq@latest
```
Review the package/version before running; pin the validated version for reproducibility. In HQ select Codex for Michael, Dwight and Jim; ensure role instructions are supplied from `agents/` and root `AGENTS.md` is visible in each checkout. Actual import/configuration UI may differ by HQ version; verify rather than assume automatic discovery. Use the setup checklist for Docker sandbox and GitHub/auth prerequisites. Founder provisions accounts/credentials through approved mechanisms, never chat. Disable automatic export to `docs/plan.md`. Start team only after repository and roles verified.

## First message to Michael (copy verbatim)
Read AGENTS.md, CLAUDE.md, agents/michael.md, docs/project.md, docs/plan.md and docs/decisions.md. Review linked specifications and rules for Phase 0. Identify only unresolved decisions blocking setup, verify current HQ capabilities and stable compatible dependencies from official docs, and propose minimal local/preview infrastructure and costs. Do not write application code. Use approved delivery gates A–F; first record Gate A operating/prototype decisions, then create the Gate B foundation board with one setup developer lane. Obtain only still-required decisions or spending approval. Each task must list exact permitted files, prerequisites, relevant project sections and observable doneWhen checks. Do not invent tools, keys, costs or test results. Never merge, deploy production or change approved scope. Report actual evidence and merge order.

## What to review first
Assignment and concurrency (`docs/assignment.md`), financial assumptions (`docs/business/financial-workflows.md`), admin/AI (`docs/admin-ai.md`) and launch blockers (`docs/decisions.md`). Founder approves each phase and merge. HQ manages task status; the plan is not an automatically generated task board. For each phase require merged preview/dev build evidence and test results. No production launch before readiness gates.

## Audit-improved v0.1 checklist
Before Michael starts, review `docs/requirements-traceability.md` and `docs/project.md` §15, particularly concurrency, pending offer cap, finance restrictions and actual provider/legal gates. The archive is documentation only. Compare with any existing repo rather than overwrite blindly. In Phase 0 verify current HQ install/agent configuration and package compatibility; run only approved commands. Do not create runtime accounts or spend before approval.

## Revised starting point
Read [ADR-001](docs/decisions/ADR-001-lean-pilot.md) and [plan](docs/plan.md) first. Founder approved the architecture-audit changes; do not request that same scope approval again. Gates govern sequence, with original Phase IDs retained for task traceability. Establish service operating scope and observe five prototypes before broad implementation. No runtime AI, weighted ranking or full admin inventory needed for pilot. Actual numerical policies, spend and release approvals remain separate.
