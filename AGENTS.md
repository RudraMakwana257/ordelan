# Marketplace — binding engineering rules
Status: lean-pilot architecture and documentation revision approved 2026-12-02; unresolved operational defaults remain proposals. Product owner owns scope, budget, production and policy. JSM HQ runs Codex development agents; it is not runtime infrastructure.

## Read before work
- `docs/project.md`: product scope and acceptance; `docs/plan.md`: approved phase sequence.
- `docs/architecture.md`, `docs/assignment.md`, `docs/admin-ai.md`, `docs/security-quality.md`, `docs/contracts.md`: normative details for affected tasks.
- `docs/decisions.md`: proposed defaults and unresolved launch gates. A conflict requires lead resolution and founder approval where scope/contracts change.

## Workflow
Michael plans and reviews, never writes app code. Jim and Dwight implement only assigned tasks and allowed paths. One task, one owner, one branch, one PR. Lead records dependencies, exact fixtures, observable doneWhen and file paths in HQ; no overlapping paths for concurrent tasks. Shared schema/contracts have a single owner at a time. Start from main; never depend on an unmerged PR. No direct main push, force push, production keys or production deployment. A founder-authorized maintainer may merge a PR, including their own, only after CodeRabbit reviews the current head, all valid findings are resolved, applicable tests and CI pass, and branch protections are satisfied. Production promotion remains founder-controlled. Disable automatic plan export that would overwrite the human-owned plan.

Stop for approved contract changes, destructive migrations, new external costs, unclear product policy, credentials, or file-scope conflicts. Ask only for decisions not answered by docs. Never invent provider capabilities, test evidence or completed work. Report limitations and exact commands/results.

## Implementation rules
- TypeScript strict; no unexplained `any`, unsafe casts, swallowed errors or hardcoded business rules. Small cohesive modules; no circular dependencies; public application interfaces only across modules. Domain imports no framework/provider SDK. Avoid speculative abstraction.
- Backend owns permissions, pricing, availability, state transitions and money; clients never write business tables. Use parameterized SQL and explicit transactions. All retries of mutating work are idempotent. No external network call while holding DB locks.
- OpenAPI is canonical HTTP contract; generated clients, stable error codes, additive evolution. Do not duplicate schemas. No direct cross-module table writes; cross-domain transaction via explicit application coordinator.
- Feature flags default safe; configuration changes are typed, validated, versioned, audited. Never let admin edit arbitrary SQL, code, prompts with unrestricted tools, or security invariants.
- Mobile/web must handle loading, empty, offline, stale, denied and error states; accessibility, translations and real device testing. No mock production behavior, fake buttons, generic AI visual styling.
- Never commit secrets, personal records or production dumps. Dev fixtures synthetic; isolated Postgres integration tests; merged migrations immutable, additive expand/contract. Production rollback must not assume destructive down migrations.
- AI output untrusted; tools reauthorize server-side. No model in booking/finance critical path. No production AI access to raw KYC, addresses, bank details or sensitive incidents.

## PR gates
Phase 0 defines scripts `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, `pnpm build`, `pnpm format:check`, `pnpm contracts:check`, `pnpm boundaries:check`. Run applicable checks; CI must pass. Record commit, commands, results, negative tests, migration impact and screenshots/preview evidence. Actual preview URL from deployment status; never guess. Early setup or post-merge migration exceptions must be documented and checked before phase completion. Use mobile dev build/emulator evidence where web preview is inapplicable. Resolve all valid review comments. No waivers without founder approval; security/data integrity failures block release.

## Task-specific rules
Read `rules/architecture.md`, `rules/coding.md`, `rules/security.md`, `rules/testing.md`, and `rules/git-workflow.md` for every task. Also read relevant `rules/backend.md`, `frontend.md`, `mobile.md`, `database.md`, `concurrency.md`, `algorithms.md`, `ui-ux.md`, `localization.md`, `ai-agents.md`, `devops.md` (all under `rules/`). Consult `docs/business/financial-workflows.md` for money and `docs/algorithms/` for booking/scheduling. `docs/plan.md` is human-owned. Treat unverified defaults as proposals, not facts.

## Audit expansion — required task reading
Use `docs/requirements-traceability.md` to map requirement → canonical specification → phase/test. Read the supplements indexed in `docs/project.md` §15 for affected tasks. Concurrency and allocation supplements govern guarded policy publish, pending offer caps and worker fencing; finance edge cases govern posting timing, chargebacks and pilot payment restrictions. Before implementation Michael checks proposed defaults and dependencies; do not expand MVP or install optional tools without evidence. Each phase must include acceptance matrix IDs. Actual tests, app wireframes, translation packs, credentials and legal terms must be produced/verified; never mark them complete based on Markdown. `CLAUDE.md` retains team workflow including review branch switching and preview checks.

## Approved delivery revision — 2026-12-02
Founder authorized the audit recommendations and documentation update; follow docs/decisions/ADR-001-lean-pilot.md and revised docs/plan.md. Gates A–F govern execution; Phase IDs 0–16 are stable workstream references, not sequential prerequisites. Apply explicit pilot/deferred scope before expanding a feature inventory. Runtime AI, weighted matching and advanced editors must not block pilot. Keep all critical integrity/security/support/recovery controls and five-locale critical flows. Numerical policies, costs and production release still need their specified decisions. Do not mark deferred tests passed. Add T18–T21 to affected tasks.
