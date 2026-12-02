# Module dependency matrix and lifecycle
The modular monolith is one deployable business backend plus worker process. No need for a network boundary between local domain modules. Each module owns its schema, internal repositories and public application ports; no private imports or cross-owner writes. Shared primitives are IDs, money, clock, event envelope and error types, not a universal business service.

| Module | Allowed synchronous dependencies (public interfaces only) | Published facts / notes |
|---|---|---|
| Identity | Auth adapter, audit port | Account status, role changed |
| Catalogue | Configuration read port | Service published/archived |
| Geography | Configuration read port | Zone published/disabled |
| Partner | Identity, catalogue, geography | Eligibility/availability facts; no booking imports |
| Scheduling | Partner schedule projection | Reservation operations; no dispatch dependency |
| Pricing | Catalogue, geography, config | Immutable quote calculation |
| Booking | Identity, catalogue, geography, pricing, scheduling, partner eligibility | Booking requested/completed/cancelled |
| Dispatch | Booking public command port, partner eligibility, scheduling, config | Offer/assignment facts; coordinator transaction for acceptance |
| Finance | Booking payable/completion projection, payment adapter | Capture, refund, payout facts |
| Support | Scoped booking/finance/partner read ports, identity | Ticket and escalation facts; mutations via authorized coordinator |
| Safety | Identity, partner restriction command, scoped booking read | Incident/restriction facts |
| Notifications | Event subscribers, scoped delivery projections | Notification outcome only |
| Analytics | Event subscribers/read projections | No source-of-truth writes |
| Admin | Public commands of owned domains | No private repositories or arbitrary SQL |
| Automation/AI | Restricted tool facade, model adapters, event/schedule | Recommendations and low-risk actions only |
| Configuration/audit/outbox | Platform primitives | No business module imports |
Booking queries assignment status via its own projection or coordinator; it never imports dispatch internals. Support actions that require multi-domain work go through top-level application orchestration, not circular service injection. Finance, dispatch and safety update booking via approved command/event, not ad hoc table mutation. Cross-owner transaction uses unit-of-work and module ports; separate databases are not assumed. Synchronous mandatory dependencies limited to correctness, not marketing, analytics or AI.

## Add/change/remove capability
1. Write requirement ID, affected owner, public contract, data migration, permissions, failure modes and acceptance. ADR if boundary/stack changes.
2. Add new service/zone/pricing within existing model using configuration; for new behavior add typed strategy with explicit version and tests, not generic arbitrary code editor.
3. Extend API and events additively, keep old clients working, register flag default off. Deploy compatible code, verify staging, publish version after approval.
4. For removal disable new intake, drain active jobs and durable events, preserve historical snapshots, export/retain as required, measure no remaining consumers. Remove runtime code only after compatibility window; destructive schema removal later with reviewed migration.
5. Rollback flag or previous compatible application; never remove a ledger or active reservation. Provider change needs identity/data mapping, sandbox contract test, dual-read or migration plan where applicable.

## Fitness gates and technical debt
CI verifies import graph (no cycles, no domain->infrastructure, no private cross-module imports, no UI->DB), generated contracts, migrations and mandatory invariants. Module owner reviews dependency graph when introducing a package. Record debt as HQ task with risk, owner, trigger/date, workaround and acceptance; no TODO replacing a safety control. At each phase review dependency count, duplication, failing tests and abandoned feature flags. New library requires license, maintained release, known vulnerability and compatibility review, replacement cost and reason over existing stack. Use lockfile and automated update PRs; no automatic production upgrade. Build thin adapters only at meaningful provider boundaries.
