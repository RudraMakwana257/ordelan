# Admin, support and AI operations

**Delivery scope:** [plan](plan.md) governs pilot versus deferred features.
## Admin command center
Queues: unassigned/overdue jobs, partner verification, safety, payment discrepancies, support SLA, failed background jobs, AI approvals, demand by zone, fairness outliers, costs and daily summary. Filter by zone/service/status/date, searchable IDs; show timestamps and reasons. Every action invokes same authorized domain command as user flows. Manual assignment must retain eligibility and acceptance. Admin cannot bypass constraints or edit ledger history.

| Area | Configurable controls | Guardrail |
|---|---|---|
| Catalogue/locations | Create/edit/archive category/service, skills, durations, polygons, zone precedence, hours | Draft/preview/publish; validate geometry and overlaps; existing jobs retained |
| Pricing/commission | Price type, visit fees, rule priority, percentage, effective date | Integer money, valid bounds, quote snapshots; future only |
| Dispatch/fairness | Weights, timeout, max attempts, strategy, fairness cohort and thresholds | Sum weights=1, safety filters immutable, simulation before publishing |
| Partner/customer | Approve verification, suspend/reactivate, skill/zone assignment | Reason, evidence, appeal, prevent new work; active jobs reviewed |
| Booking | Pause intake, reschedule/cancel/reassign, customer contact | State machine and audit, no forced assignment |
| Finance | Reconcile, approve refund, payout schedule, review discrepancy | MFA/re-auth for high risk, maker/checker when staffed; founder-only initially; no arbitrary transfers |
| Support/safety | SLA, hours, categories, escalation, knowledge base | P0 alert independent of AI, emergency guidance |
| AI/automation | Enable provider/agent/job, model allowlist, free-only budget, limits, retry policy, pause/kill | No secrets displayed, no arbitrary code/tools; disabling AI does not disable safety/booking |
| Language/content | Locale enable, translation draft/review/publish, FAQ/banner/SEO | Reviewed safety/legal translations; fallback |
| Staff/features | Invite, scoped RBAC, feature flags, rollout and drain | No self-escalation; audit and step-up auth |

Config workflow: typed schema → validate cross-field constraints → preview diff/affected scope → authorized publish immutable version → effective time → invalidate caches → observe → rollback by publishing previous values as new version. Drafts never affect live jobs. Emergency pauses block new intake or affected job class; preserve existing bookings and show operator recovery queue. Audit actor, reason, target, before/after safe values, policy version, request ID and time; redact secrets. No generic workflow editor in MVP.

## Roles
Founder super admin invite-only MFA; operations manages bookings/dispatch but cannot pay; support assigned tickets/limited booking views; verification restricted private documents, not bank details; finance ledger/reconciliation/refund/payout, not KYC; content translations/catalogue drafts; analyst read-only aggregate. Separate agent identities, scoped tools. Server denies by default; object and field authorization, no direct client DB. Founder may hold multiple roles initially; future maker/checker separation.

## Support
Profile > Help & Support and active booking shortcut for both apps. FAQ → deterministic status lookup → optional AI triage → human ticket → specialist/emergency. User may request human at any point. Ticket form category, booking reference, description, attachments, preferred language; status timeline, messages, resolution and reopen. Suggested P0 immediate founder alert, P1 30 min staffed hours, P2 4h, P3 24h, P4 72h; internal targets only. Dedup similar open ticket only with user confirmation. SLA deadlines persisted; worker escalates overdue once; no raw incident narrative in alerts. P0 immediate threat: advise contacting local emergency services, move to safety when possible; do not wait for platform. Founder records incident, limits access, checks active jobs, investigates fairly, preserves evidence according to approved retention. No AI verdict or automated punishment.

## Runtime AI
Only Gemini primary and Groq fallback. Direct provider adapters behind `AiGateway` (structured request/response, timeout, error classification, usage, policy check); Google ADK optional after demonstrated need and compatibility. No runtime dependence on Codex/HQ. Start with support classification, approved FAQ draft answers, operations summary, translation drafts and daily reporting. Finance/fraud/quality recommendations read-only; actual assignment/pricing/payment/settlement deterministic. Do not create permanent agent servers for logical roles.

Flow: durable event → deterministic solution if possible → check purpose, consent/data policy, budget and allowlisted task/model → redact identifiers and private text → Gemini → validate JSON schema and facts → on eligible transient/rate-limit/unavailable error use Groq only if separately approved for same data/task → manual queue if neither available. No fallback for safety refusal, invalid authorization or disallowed data. Schema-invalid outputs may retry once within budget; never execute unvalidated content. Use bounded deadline/retries, circuit breakers and separate low-priority queue/concurrency. Store redacted run metadata, tokens, provider, model, prompt version, validation result and cost; no raw secrets or sensitive messages. Free-only means no paid fallback; verify account billing settings and terms, do not rely solely on estimated spend. Rate-limit by task/user/global and stop before quota exhaustion. No guaranteed free quotas or production SLA. If private data cannot be safely minimized and provider terms verified, do not send; manual handling.

Tool permissions: read own sanitized booking context for support, create ticket/FAQ draft as low risk; proposed reschedule/refund requires explicit authenticated user/founder approval with exact payload hash, expiry and one-time use. No direct SQL, bank changes, role grants, payout execution, suspension, safety judgments or production deployment. Treat customer text and retrieved content as untrusted data; tool arguments validated, each action reauthorized, outputs escaped. Agent cannot grant itself permissions. Kill switch and manual workflow tested. Evaluate multilingual hallucination, prompt injection, provider outage, quota exhaustion, tool abuse, stale approvals and unsupported factual claims before enablement.

## Detailed implementation supplements
[Admin screens and permission matrix](applications/admin-platform.md), [agent registry and evaluations](ai/agent-operations.md), [service quality and pilot](operations/quality-and-pilot.md).

## Pilot boundary
Runtime AI and its admin UI are deferred and disabled/absent. Human support, deterministic status, manual reporting and urgent alerts work without model credentials. AI-specific acceptance applies before later enablement, not before pilot. Dispatch weight controls and specialized config editors are deferred; simple rotation, basic typed controls, safe manual offers and audit remain mandatory.
