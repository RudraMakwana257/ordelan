# Lean DevOps, reliability objectives and runbooks
Single API + separate worker processes, managed PostgreSQL/PostGIS, private storage, separately deployed marketing/admin, mobile builds. No Kubernetes/Redis/Kafka or multiple regions initially. Local/test/staging/prod credentials separate; CI synthetic DB. Production founder-controlled. Shared DB and initial shared host are known failure domains; not high availability. Select hosting in Phase 0 from actual quotes, commercial terms, backup and support.

## Proposed pilot service objectives (internal, not promises)
| Metric | Initial objective / alert |
|---|---|
| Core API availability | 99% monthly measured successful eligible requests, exclude client validation errors; record downtime rather than hide it |
| Core API latency | p95 < 750 ms for normal reads/writes excluding external checkout, measure actual workload |
| Dispatch queue age | Alert if pending > 2 minutes beyond scheduled time; offer deadlines remain DB authoritative |
| Financial reconciliation | Daily review, any unexplained mismatch alert; integrity defects block release |
| Backup recovery | Business-loss-derived RPO/RTO must be approved before live; verify missing-interval recovery and provider capability |
| Mobile | Crash-free sessions target >99%; record sample count, not statistical claim from small pilot |
| Support | Staffed hours only; P0 alert immediately, response capacity published truthfully |
A 99% monthly availability objective has roughly 7.2 hours error budget in 30 days. If budget exhausted or integrity failure, pause feature rollout and prioritize reliability; don't automatically claim SLA. Measure with synthetic probe and logs, define denominator/time window. Set alerts actionable to solo founder, not dozens of noisy pages. No 24/7 human promise.

## Resource limits and release
Phase 0 records host RAM/CPU, DB max connections, pool budgets for API/dispatch/finance/AI/maintenance (reserve emergency admin headroom; sum under approved DB limit), worker concurrency, queue retry/backoff/DLQ, storage/upload limits and AI token/budget caps. Load test to set real numbers; don't invent instance size. API and essential worker isolated from AI via separate queue and concurrency; scale worker/API independently when measured. CI lint/type/format/unit/integration/build/contracts/boundaries/security; reviewed migration, actual preview/mobile dev build. GitHub branch protection and required checks apply. Authorized maintainers may merge after the repository merge gates pass; production promotion remains founder-controlled. Pin runtime/dependencies and immutable build SHA; separate staging and production. Version mobile/API releases, keep previous supported app API contract through proposed 90-day minimum compatibility window and until observed adoption permits removal; security-critical forced upgrade only with clear support and founder approval. Use expand/backfill/contract; rollback compatible application, forward-fix schema. Release notes, flags default off, no production test data.

## Runbooks (owner: founder initially)
| Incident | Immediate action | Recovery and evidence |
|---|---|---|
| API/DB unavailable | Pause unsafe mutations, show outage; inspect health/connection saturation | Restore service, verify read/write, active assignments/ledger; no false success |
| Dispatch stuck | Inspect queue age, lease token, booking generation; pause affected dispatch if needed | Restart worker, fenced reconciler, overdue offers release; verify no duplicates |
| Payment uncertain | Disable affected payment method if needed, preserve intent/reservation | Provider lookup/reconcile, no blind retry; record discrepancy resolved |
| AI quota/provider outage | Kill switch or approved fallback; manual FAQ/tickets | Check budget/privacy before reenable, core bookings unaffected |
| Push/email down | Keep inbox and poll; queue retry | Verify delivery attempts and stale event suppression |
| Leaked secret | Revoke/rotate, isolate affected process, preserve evidence | Confirm old credential rejected, investigate data access, legal notification review |
| Migration failure | Stop rollout, retain compatible prior app, don't drop tables | Forward repair reviewed migration and restore if required; test data consistency |
| Backup restore | Isolated target, no overwrite production blindly | Restore, verify schema/version, ledger balance, assignments, permissions and deletion/retention; record achieved RPO/RTO |
| Safety incident | Immediate founder alert and emergency guidance, separate from AI | Restrict affected access, specialist review, preserve evidence, customer/worker follow-up |
| Cost spike | Disable nonessential AI/analytics, inspect billing and quotas | Founder approves spend; core services preserved; document source |
Severity: SEV0 safety/financial integrity/security breach; SEV1 core unavailable; SEV2 degraded feature; SEV3 minor. Record start, impact, mitigation, owner, end, follow-up. No fictional incident drill. Log request/event IDs and safe codes; Pino/OTel/Sentry candidate, redact PII and tokens. Daily backup status, daily reconciliation, weekly fairness/cost review, periodic restore/access review. Dependency update bot opens reviewed PRs; no unattended production deploy.

## Recovery across the lost-data interval — mandatory before live pilot
The former 24-hour RPO/4-hour RTO values are planning candidates, not accepted loss tolerance. Before selecting a plan, document tolerable loss separately for bookings, consented quotations, cash evidence, financial intents/audit and private storage; select and verify point-in-time recovery or an alternative sufficient for those limits. Provider features and cost require validation. No live intake until recovery limits and residual risks are explicitly accepted.

Restore drill: (1) isolate the target and disable dispatch/outbox/external-effect workers; (2) identify backup watermark and missing interval; (3) restore DB and verify referenced private objects; (4) obtain provider captures/refunds/transfers and durable operational evidence through a known cutoff; (5) compare intent IDs and external references before any replay; (6) reconstruct or escalate missing bookings, approvals and cash confirmations from authorized evidence, never invent customer consent; (7) reapply access revocations/deletions and reconcile active jobs with affected parties; (8) record reconciled-through watermarks and unresolved cases, then founder authorizes restart. Provider lookup alone cannot recover cash or scope approvals; define a protected independent evidence/recovery mechanism with retention and access rules before launch, or choose recovery capability that meets the approved loss bound.

Synthetic acceptance includes a capture/refund after backup, a post-backup cash confirmation, an approved duration change, a missing storage object and an already-sent outbox effect. No duplicate payment, payout or notification when workers resume. Balanced journals and row counts are necessary but insufficient. Unresolved affected jobs/money remain blocked and visible; record achieved recovery time and source-specific data loss.
