# Architecture and dependency rules
## Decisions
TypeScript strict, supported Node LTS, pnpm/Turborepo; React Native + Expo (two mobile apps), Next.js (two web apps), NestJS + Fastify backend, PostgreSQL/PostGIS with Drizzle and parameterized SQL; Supabase managed Auth/DB/storage, pg-boss worker, OpenAPI generated clients, i18next/ICU, TanStack Query, React Hook Form; Zustand only when needed. Razorpay candidate subject to approval. Gemini primary and Groq fallback only; direct SDK adapters, no ADK dependency initially. Use a supported stable version matrix validated in Phase 0, lockfile, official docs and reproducible builds. Python/Go/Java/Flutter are valid but another language increases solo maintenance; PostgreSQL fits financial and scheduling constraints better than document-first storage for this product.

## Boundaries
Modular monolith: identity, catalogue, geography, partner, scheduling, booking, dispatch, pricing, finance, support, safety, notifications, admin-config, automation/AI, audit. Each owns tables and commands; other modules use explicit public interfaces, read projections or versioned events, not private repositories. Domain has no framework imports; application orchestrates; adapters implement external ports. No circular import; lint dependency graph. Avoid unnecessary shared utilities. Cross-domain booking acceptance uses one local transaction coordinator, not distributed saga for a single DB. Finance owns ledger writes; admin invokes commands, never bypasses.

## Runtime
Mobile/web → HTTPS API → modular domain → Postgres. API and worker run separately (may share host initially); worker queues by priority: dispatch, finance, notification, low-priority AI/reporting. Reserve worker concurrency and DB connections for essential work. Marketing is independently deployed and can serve cached public catalogue. Provider calls time-boxed; no network inside transactions. Transactional outbox committed with business writes; publisher retries; consumers deduplicate event IDs; versioned event schema. pg-boss job durability does not imply external exactly-once effects.

| Dependency failure | Degraded behavior |
|---|---|
| AI or both quotas exhausted | FAQ and manual support, no impact on booking |
| Push/email | Durable retry, inbox/polling remains authoritative |
| Worker | Booking visible as pending, restart/reconcile overdue offers, alert founder |
| Maps | Approved saved coordinates/manual pin, rough distance, no invented ETA |
| Payment | Pending state, verified reconciliation; no blind retries or duplicate charge |
| Auth | Existing valid sessions where verifiable; new login fails safely |
| Storage | Retry optional uploads, do not approve incomplete KYC |
| DB/API | Fail closed for critical writes; show outage, no false confirmation; restore/recover |

Shared database and host remain failure domains; loose coupling is not high availability. Pilot accepts modest downtime, with documented recovery. Scale based on measured p95 latency, queue age, DB saturation, workload, error rate. First optimize queries/indexes, separate workers/hosts, pool connections, scale stateless API; extract modules only for measured need. Redis, Kubernetes, Kafka and multi-region deferred.

## Change management
Additive contract versions; older mobile builds remain supported per release policy. Expand DB schema, deploy compatible code, backfill, switch reads, retire only after old clients gone and approved retention. Config immutable version + effective time; bookings retain snapshots. Feature flags support disable/drain/rollback; disable new requests without silently deleting active jobs. Provider adapters only at meaningful boundaries. No guarantee against all future migrations.

## Deployment and operations
Local Docker Compose or approved isolated services, CI ephemeral, staging separate project, production founder-owned. No production secrets in HQ sandboxes. Phase 0 sets supported Node/pnpm versions, lockfile and reproducible commands. CI checks lint/type/format/unit/integration/build/contracts/dependency boundaries, secrets and dependency scan; review migrations and preview evidence. Promote immutable build after merged staging tests. Expand-contract migrations; rollback application to compatible prior build, forward-fix DB; never blindly roll back data. Separate API/worker health checks and graceful shutdown; scheduled reconciliation of stuck offers/payments/outbox. Monitor p95 latency, errors, DB pool saturation, queue age, dispatch success, reconciliation drift, AI spend and support SLA. Logs structured with request/event IDs, no raw PII. Alert founder on critical outage, safety incident and failed reconciliation. Restore backup into isolated DB, reconcile the missing interval and external effects, validate storage, row counts, ledger balance and active booking consistency, and document achieved RPO/RTO. Cost alerts before paid resources. No Kubernetes or Redis initially.

## Detailed implementation supplements
[Module boundaries](architecture/module-boundaries.md), [technology decisions](architecture/technology-decisions.md), [operational runbooks](devops/operations-runbooks.md).

## Lean pilot delivery boundary
Keep the selected stack and module boundaries. Introduce modules/packages only when consumed by the complete journey in [plan](plan.md); do not scaffold speculative AI/reporting services. API, essential worker and database correctness remain first-class. Runtime AI is absent/disabled at pilot; all support and operating reports have manual/deterministic paths. Validate separate connection modes and budgets for API, pg-boss workers and migrations in the foundation spike. Admission control, atomic quote/time changes and lost-interval recovery are mandatory per their canonical specifications.
