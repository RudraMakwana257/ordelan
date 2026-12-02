# Admin and founder command center — MVP product specification

**Delivery scope:** [plan](../plan.md) governs pilot versus deferred features.
One web admin with permissions, not separate support system. Default landing is actionable queues, not vanity metrics. Desktop-first responsive, keyboard accessible, searchable, filters by date/zone/category/status and opaque ID. Each action has confirmation for risky changes, reason, expected version, result and audit. All admin commands use the domain APIs. Founder is sole authorized operator initially; future staff roles not public registration.

| Navigation / screen | Fields, controls and acceptance |
|---|---|
| Command center | Today booked/fulfilled, unassigned/overdue, pending approvals, urgent safety, finance discrepancies, failed jobs, AI usage, costs; click through queue; show data freshness |
| Bookings / detail | Search/filter, history, current assignment and quotes, status/payment separate; reschedule/cancel/reassign via valid state machine, no arbitrary status edit |
| Dispatch / fairness | Offer timeline, rank explanation, eligibility reasons, current caps/holds, first-offer deficit, high-value distribution, demand vs supply; manual offer same eligibility; config simulation before publish |
| Partners / verification | Application, skills, zones, availability, evidence access audited; approve/reject/review/suspend with reason, appeal and active job handling |
| Customers | Contact masked, booking/ticket history scoped, suspension/reactivation and deletion request; no password impersonation |
| Catalogue | Categories, services, skill requirements, pricing type, duration, inclusions, translated copy, archive/enable; preview affected locations |
| Zones / demand | Draw/import validated polygon, priority, services/hours, active flag, area interest counts; preview overlap; no silent reassignment |
| Pricing / commission | Draft version, precedence, effective date, labour/material/tip treatment, sample calculations, diff/publish; historical snapshots protected |
| Scheduling / intake | Working hours, duration/buffers, availability exceptions, capacity and pause; show affected active jobs before edit |
| Finance | Payment intents, verified capture, reconciliation discrepancies, refund approval, cash receivable, settlement preview and review, chargebacks; no unrestricted transfer or ledger edit |
| Support | Queue/ticket, priority, owner, deadlines, messages, status, reopen/escalate, linked booking; user can request human; no sensitive data to unapproved AI |
| Safety | Restricted incident queue, severity, evidence, access log, emergency guidance and specialist escalation; no automated verdict |
| AI / automation | Gemini/Groq enable, approved model/task, budget limits, free-only, run history, queue/retries, approval, pause/kill; no raw prompt/SQL admin editor |
| Localization / content | Locale registry, translation draft/review/publish, completeness, FAQs/banners/SEO, fallback; safety/price reviewed |
| Staff / permissions | Invite, scoped role, deactivate/revoke, audit; no self-escalation, reauth for permission changes |
| Settings / feature flags | Typed settings with defaults, validated range, scope, preview, published history, rollback, drain; security invariants immutable |
| Audit / system health | Actor/time/reason/version, redacted before/after, worker lag, error rates, DB/backup status, actual vs estimated spend; no secrets |

## Field-level role boundaries
| Role | Allowed | Explicitly denied |
|---|---|---|
| Founder | All domain-approved admin operations with step-up | Direct DB edits, bypass constraints, exposing secrets |
| Operations | Booking/dispatch, service zones, partner operational status | KYC original documents unless assigned, bank/payout, role grant |
| Support | Assigned tickets and minimum participant/booking facts | Full payment instrument, unrelated tickets, KYC, pricing publish |
| Verification | Restricted applicant evidence and skill assessment | Bank, payout, unrelated customer address |
| Finance | Ledger, masked payout destination, approved refunds/settlements | Raw KYC, safety narrative, role changes |
| Content | Draft/publish approved public content/locale as granted | Private customer/partner data and finance |
| Analyst | Aggregate pseudonymized metrics/export if granted | Raw addresses, bank, KYC, support conversations |
| AI identity | Individually scoped tool calls | Staff roles, unrestricted exports, destructive actions |
Founder may combine roles while solo; privileged actions record actor and reauthentication, not fake two-person approval. Future independent maker/checker configurable, never enforced by a second AI pretending human.

## Configuration and export workflow
Draft → schema/range/cross-field validation → preview affected future jobs and version diff → step-up for high risk → publish with expected version → immutable history → monitor → rollback by new revision. Hard invariants cannot be disabled. Global pause intake and scoped service/zone/dispatch/AI pauses independent; existing jobs drain or enter explicit resolution. Configuration uses concurrency guard protocol. Bulk actions deferred except read/export and bounded safe archive with per-item result; no bulk refunds/suspensions in pilot. CSV export scoped, audited, redacted, spreadsheet-formula safe and short-lived; only approved business need. UI shows failure per item, never false success. Configurations require backend defaults and safe fallback; if new software behavior needed, use code/ADR not arbitrary admin expressions.

Acceptance: cross-role object/field tests, config publish race, rollback leaves historical prices, manual assignment cannot bypass safety, disabled zone blocks new requests, support and AI pause independent of bookings, cash reconciliation and actual audit trail. Dashboard numbers have definitions, source and timestamps; no invented savings or system uptime.

## Pilot operations console versus future inventory
The screen table above is the target inventory. Pilot builds only actionable booking/unassigned/overdue queues, partner verification, basic catalogue/prices/approved zone selection, safe manual offers/reschedule/cancel, pending admission controls, quote conflict resolution, payment/commission reconciliation, human support/safety, audit and intake pause. Each queue shows deadline, reason, freshness and next action. Minimal typed versioned configuration is required; reusable general editors are not.

Defer polygon drawing (use validated reviewed imports), fairness weight/simulation UI, AI screens, translation CMS (reviewed versioned packs suffice), staff invitation management beyond secure founder provisioning, broad analytics and bulk exports until needed. Backend permission boundaries and audit still apply. Use authenticated reviewed commands/imports, never raw production DB edits. Record intervention start/end or honest manual time estimates by booking and reason, with privacy controls, to identify automation needs.
