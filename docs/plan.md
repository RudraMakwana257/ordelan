# Delivery plan — founder-approved lean pilot revision
The founder authorized this architecture-audit revision on 2026-12-02. This authorizes the documentation scope and delivery sequence below, not production release, provider spend, numerical policy defaults or legal/accounting decisions. Version remains v0.1.

## Execution rules
Deliver the gates below in order. Phase IDs 0–16 are retained as stable workstream references for existing requirements and acceptance IDs; they no longer prescribe numerical execution order. A workstream can contribute a pilot slice and a later extension. Do not complete every Phase 0–14 feature before pilot. Never mark an entire workstream complete when only its pilot slice passed.

One HQ board per delivery gate; tasks identify workstream, pilot/deferred scope, acceptance IDs, exact file ownership, dependencies and observable doneWhen. Phase 0 setup has one developer owner. Later independent work may use the existing team workflow only with explicit prerequisite merges and non-overlapping paths. Shared schema/contracts have one writer. Integrate each feature across backend and relevant clients before widening scope. Founder retains merge and production promotion. Disable automatic export over this human-owned plan.

## Gate A — define service operation and validate interactions
Before broad implementation, define a small catalogue of bounded carpenter repairs and inspection visits, actual vetted supply and selected approved polygons within the four target areas. Plumbing/electrical remain disabled without qualified supply. Specify inclusions, duration limits, inspection fee, materials, cancellation, rework, support coverage and follow-up work. Do not advertise general custom/multi-day carpentry under a single-interval model.

Prototype five flows: request/confirmation, partner offer, extra work plus schedule change, completion/payment, and no-show/dispute. Observe representative customers and workers on affordable phones. Validate worker login, price comprehension, requested versus confirmed status and readable critical content in all five locales. Record actual findings and revise prototypes; no invented pass counts. Decide navigation from observed use. Exact commercial/legal policies remain explicit launch gates.

Evidence: service operating sheet, screen prototypes and findings; UX portions of T05/T06/T07/T08/T11/T12, without claiming runtime tests passed.

## Gate B — minimal technical foundation
Validate stack compatibility, API/worker/migration connection modes and budgets, managed DB extensions, auth redirects, secure storage and real device builds. Scaffold both mobile apps, minimal admin and public information web surfaces. Introduce only consumed packages and required modules. Implement permissions, contract generation, migrations, observability, outbox and critical DB constraints. Select recovery capability from approved tolerable business loss and actual provider capability.

Evidence: T01, T02, T03; executable scripts and real preview/device results. No payment or AI production account required for scaffolding.

## Gate C — one complete journey in staging
Build customer request → bounded pending demand → founder-assisted eligible offer → partner acceptance → execution → approved extra quote/time change → completion → payment record/reconciliation → support. Every slice includes its small admin action, audit, translations and notification/failure handling. Do not postpone support or localization until after the journey is built.

Use simple deterministic eligible rotation and founder intervention. Scheduled visits first; immediate requests remain disabled until staffed response and capacity are demonstrated. Choose at least one approved payment method before implementing live collection. Cash-first is permitted only with approved collection/commission policy and confirmation/reconciliation; online must pass provider-specific acceptance before enablement. Never simulate payment success. Retain the ledger and accounting boundary for either method.

Evidence: pilot portions of T04–T12 and T14, plus T18/T19. Includes both installed apps, founder queue, safe payment/commission records, support and critical five-locale content. Weighted fairness, AI, staff management and specialist editors remain deferred.

## Gate D — hardening and controlled pilot release
Test the integrated journey, races, authorization, offline/reconnect, notification failure, payment uncertainty for the enabled method, accessibility and recovery across the lost-data interval. Close critical safety/security/integrity defects. Exercise founder-assisted dispatch and support. Publish minimal truthful contact, service-area and policy information; full marketing/SEO is not required.

Evidence: T15, T16, T20, T21 and applicable earlier tests. T13 is not required while AI is absent/disabled; verify core flows have no AI dependency. Provider-specific checks for disabled payment methods are explicitly deferred, not passed. Founder signs the launch checklist, approved immutable build and controlled capacity. Invite customers in manageable cohorts from the existing 40–50 users.

## Gate E — operate, measure and stabilize
Review completion, unfulfilled demand, complaints, cash/payment discrepancies, contribution, partner net/time, repeat use and founder intervention minutes per booking. Record denominator, period and assumptions. Fix observed failures before expanding. Do not infer repeat demand or statistical fairness from a tiny sample.

Evidence: T17, measured operational report and decision to continue, narrow, pause or expand. Numerical expansion thresholds need founder approval based on actual data.

## Gate F — automate and expand from evidence
Select only measured bottlenecks: automatic rotation, reminders, better operational editors, advanced fairness, richer analytics, online methods not yet enabled, optional AI, broader marketing, additional services/zones. Each extension needs applicable acceptance and scope approval before release. Weighted dispatch requires simulation and shadow comparison against simple rotation; AI requires T13 and provider/privacy validation. Retain safety, money and scheduling invariants.

## Stable workstreams and acceptance mapping
| Phase ID | Workstream | First delivery / deferred extension | Acceptance |
|---|---|---|---|
| 0 | Repository and compatibility | B: minimal foundation | T01 |
| 1 | Contracts/data/design | A prototypes; B foundations; extend per slice | T02, T21 |
| 2 | Identity/profile | B; worker login validation in A | T03 |
| 3 | Catalogue/prices/zones | A operating scope; C approved small catalogue | T04 |
| 4 | Partner onboarding | C manual verification and basic availability | T05 |
| 5 | Booking/scheduling | C admission and truthful requests | T06, T18 |
| 6 | Dispatch | C founder-assisted eligible rotation; F weighted scoring | T07 |
| 7 | Execution/quotations | C scope/time approval and completion | T08, T19 |
| 8 | Finance | C enabled method and ledger; F other methods | T09 |
| 9 | Admin | C daily queues, typed controls and audit; F advanced editors/staff UI | T10 |
| 10 | Support/safety | C human resolution and incident path; F richer chat/reviews | T11 |
| 11 | Notifications/localization | Every C slice, five critical locales; F editor automation | T12 |
| 12 | AI | F only, absent/disabled for pilot | T13 |
| 13 | Marketing | C minimal public facts/policies; F full SEO/content features | T14 |
| 14 | Hardening/recovery | Each slice; D integrated release gate | T15, T20, T21 |
| 15 | Private pilot | D founder promotion | T16 |
| 16 | Feedback/stabilization | E, continuing through F | T17 |

Safety, authorization, quote consent, booking uniqueness, schedule exclusion, audit, financial integrity, human support and recovery are mandatory pilot scope. Full product inventories describe future capabilities where explicitly deferred by this plan; they are not all launch prerequisites.
