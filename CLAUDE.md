# Home services platform — Team Rules (blueprint v0.1)

A fair home services marketplace, developed by agents using JSM HQ and Codex. Every agent follows this file. The orchestration tool adds your role, team, workflow rules and tools when your session starts.

Read `AGENTS.md` first: its engineering rules are binding for all agents. This file preserves the original team workflow, adapted for this stack. HQ tools and provider configuration must be checked in the installed version; do not invent them.

## Docs

| File | Read it for |
|---|---|
| `docs/project.md` | What we build: features, data model, API routes, security rules, design |
| `docs/plan.md` | Delivery gates in build order, with stable phase/workstream IDs (human-owned) |

Your task (from `get_my_task`, or the configured equivalent) lists the `project.md` sections it needs. Read those sections and any referenced rules, not the whole file by default.

## How to talk to the product owner

- Lead with the answer or result. No preamble or recap at the end.
- Short sentences, plain words. No paragraph over three sentences.
- A table for comparisons, a numbered list for steps. Plain text for a short answer.
- Need a decision? Use the AskUserQuestion tool if available: 2–4 options, recommended first, marked `(Recommended)`, one line on why each. Otherwise ask in chat using the same format.
- One decision at a time unless linked. Never more than three.
- Say what you know vs. what you're guessing.

## Before you open a PR

- Run all required local checks (see Commands). All must pass.
- PR body: what changed, how you tested, and the task's done-when list with each item checked or explained.
- Open the PR, test the deployed preview once available, and add its actual URL and results to the PR. For mobile use installable dev builds or emulator evidence; backend-only tasks use integration evidence plus a reachable dev API when applicable. Do not mark preview-dependent checks as passed before testing them.
- If the hosting project is not connected yet (early Phase 0), say so in the PR and skip this preview check only.

## Checking your change on a preview

- Get the actual preview URL from the PR deployment comment or deployment status. Never guess it from the branch name.
- Wait until deployment succeeds. Use the founder-approved preview authentication mechanism on protected previews. Read any bypass secret from the approved environment, never print it.
- For Vercel, if selected: use `gh pr view <n> --comments` or `gh api repos/<owner>/<repo>/deployments?ref=<branch>`. Send `x-vercel-protection-bypass: $VERCEL_AUTOMATION_BYPASS_SECRET` on requests; for browser tests also send `x-vercel-set-bypass-cookie: true` on the first request.
- If blocked by the sandbox, request access to the approved preview domain pattern rather than individual preview URLs. For Vercel this is `*.vercel.app`.
- If a preview check needs a migration that cannot be applied until merge, run the isolated migration tests first, document the blocker in the PR, and complete the dev/preview integration check after merge before the phase is done.

## When you must stop and ask

| Situation | Do |
|---|---|
| You need to change an approved shared contract, or change/drop an existing table or column | Stop. The lead plans the contract change; the product owner approves it. An explicitly assigned initial contract task may create the approved contract. |
| The task is unclear or conflicts with `project.md` | Stop. Ask. Don't guess. |
| You need an account, key or sign-in | Stop. Say exactly what you need and where it goes. Accounts and sign-ins are the product owner's job. |
| A task needs edits outside its permitted files | Stop. Ask the lead to resolve the scope or file conflict. |

## Reviews and your next task

- Fix every valid automated-review or lead comment on the same branch. If a comment is wrong, reply on the PR with the reason. Answer every thread.
- Once your PR is open and in review, the lead may give you your next independent task. Take it on a new branch from `main`.
- When review comments arrive on an earlier PR, switch back to that branch, fix, push and return. Don't call `set_my_status` for the earlier task if it updates the current task. The orchestration tool tracks the earlier PR independently if supported.
- Never start a task that needs code from one of your open PRs. If nothing independent is ready, say so.
- Never push directly to `main` or force-push a branch under review. A maintainer authorized by the product owner may merge their own PR after the same CodeRabbit review, testing, CI and branch-protection gates as any other PR. The product owner controls production promotion.

## Database rules

- All business reads and writes go through the NestJS API and module-owned Drizzle repositories. Owner-scoped queries run only after server authorization; use distinct restricted database roles for runtime and migrations. Supabase Auth is not authorization for business tables.
- Migrations are versioned files in `packages/database/migrations/` (proposed Phase 0 path), named the generated and committed Drizzle migration sequence. Never edit a merged migration.
- Every new table or function ships with least-privilege grants and applicable access policies in the same migration (see `project.md` §7 and §9). Add tables or columns only if the task says so.
- Test migrations, policies and functions with Testcontainers or the approved isolated PostgreSQL test environment. Do not create unapproved databases or local service stacks.
- If dev is shared, never apply an unmerged migration to it. After merge, apply it through the approved dev-only migration command, record its version, regenerate the canonical OpenAPI SDK if HTTP contracts changed, and confirm that the generated contract matches the merged code. Report discrepancies to the lead.
- Agents work on dev only. Never touch the production database or use production keys. The product owner applies production migrations before promoting the build.
- Migrations are additive: the live version must keep working while one runs. Drop or rename obsolete fields only in a later approved PR, when no deployed code uses them.

## Security rules

`docs/project.md` §9 and `docs/security-quality.md` plus linked security rules define the security baseline. The ones you must never break:

- Check authorization and plan/role on the server for every gated action. Never trust the client.
- Owner reads must be scoped by the approved access boundary. Never bypass it with a privileged client and a manual owner filter. Privileged writes happen only after authorization.
- Render untrusted content safely. Never render raw visitor or model output as HTML.
- No secret in public environment variables, client bundles, commits, logs or chat. Never remove real env files from `.gitignore`.

## Code conventions

| Area | Rule |
|---|---|
| Types | TypeScript strict, no unexplained `any` or unsafe casts. Import API types from the shared contract; never redefine them. |
| API input | One canonical route schema; derive OpenAPI and shared client types from it. |
| API errors | `{ error: { code, message, requestId, details? } }` with the right HTTP status, unless specified otherwise. |
| Tests | Vitest, real PostgreSQL integration tests, Playwright and Maestro as applicable. At least one meaningful test per route and business-rule function; cover security boundaries and failure cases where applicable. |
| New dependency | Allowed within approved stack/budget. Name it and the reason in the PR body. |
| UI | Follow `project.md` §13. Reuse components in `packages/ui-web` and `packages/ui-mobile`. |
| App name | `APP_NAME` from the shared configuration package. Never hardcode it. |

## Commands

Phase 0 must implement or document applicability of these proposed commands; none is claimed to exist yet. See `AGENTS.md` for the full CI gate list.

| Command | Does |
|---|---|
| `pnpm dev` | Run the app locally |
| `pnpm typecheck` | Type checks |
| `pnpm lint` | Lint checks |
| `pnpm test` | Automated tests |
| `pnpm build` | Production build check |
| `pnpm contracts:check` | Verify generated SDK and OpenAPI agree |
| `pnpm test:integration` | Real isolated database integration tests |

All required checks must pass before opening a PR. Production build checks do not authorize production deployment.
