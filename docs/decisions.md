# Decision register and launch blockers
## Confirmed product direction
**Ordelan** is the founder-approved working brand; `ordelan.in` is the intended India-first primary domain and `ordelancompany.com` the intended defensive/global redirect, all subject to registration and legal clearance in [ADR-002](decisions/ADR-002-brand-and-domain.md). Carpenter primary; plumbing/electrical secondary; Bopal, South Bopal, Satellite, ISCON; existing 40–50 pilot users. Separate customer/partner apps, marketing web, admin/support web. Google/email authentication; affordable mobile OTP if feasible. Five initial language variants. Gemini primary, Groq fallback, no additional runtime AI providers. JSM HQ + Codex for development. Admin controls business configuration, fair opportunity, safety, sustainable 10–15% commission target. Solo founder retains human decisions and production release.
## Proposed defaults — approve before affected phase
| Decision | Default | Validation |
|---|---|---|
| Brand registration | Ordelan working brand; Ordelan customer app; Ordelan Partner professional app | Complete ADR-002 trademark, MCA, domain and handle gates before public launch or material spend |
| Stack | See architecture.md | Phase 0 compatibility spike and lockfile |
| Commission | 12% labour-only; materials and tips excluded | Cost model, tax review, partner agreement |
| Dispatch | Founder-assisted eligible rotation; 90s/3 attempts remain candidates | Real-device delivery, staffed fallback and rotation tests; weighted model deferred |
| Fairness | Simple eligible rotation; weights deferred | Shadow comparison before weighted enablement; no guaranteed earnings |
| Payout | Weekly reconciliation | Provider approval, legal/tax and cash collection policy |
| Slots | Scheduled first; immediate requests disabled initially | Admission limits, duration/travel, staffed response verified |
| Auth | Google, email OTP; phone optional; admin MFA | Email delivery, SMS DLT, iOS login review |
| Release | Invite-only pilot, Android first if iOS provisioning delayed | Founder approves distribution; both codebases supported |
| AI | Free-only; no sensitive customer data to unapproved inference | Terms, quota, data handling, task accuracy |
| Infra | Managed DB; API and worker separate processes | Budget, restore drill; hosting vendor not yet selected |
| Recovery | Business-loss-derived RPO/RTO; previous 24h/4h numbers are unapproved candidates | Restore exercise and founder acceptance; no guaranteed SLA |
| Support | Staffed hours published; no 24/7 promise | Founder coverage and emergency procedure |

## Unresolved launch gates
Founder approves exact zone polygons, catalogue/prices, partner capacity and skill checks, minimum visit fee, cancellation/refund terms, payout/cash policies, legal entity, applicable tax/GST/TDS and consumer/privacy obligations, marketplace payment provider onboarding, incident response and insurance position. Obtain qualified advice where needed. Confirm app store distribution policies, SMS provider/DLT and email quotas, API hosting costs, backup retention, AI commercial terms and privacy. No invented prices, credentials, dates, verified providers or live test results. No public launch until applicable gates cleared.

Changes: proposal → impact analysis → founder approval → ADR → implementation/tests → release. Do not silently change plan or policies.

## Audit additions — proposed defaults, not founder approvals
| Decision | Proposed | Before use |
|---|---|---|
| Pending offers | One exclusive outstanding per partner; short allocation guard | Phase 6 contention/fairness test |
| Booking complexity | Single service category and single partner, same-category units only | Phase 5 confirm; team/mixed jobs deferred |
| Finance | One payment method, no split tender or extra collection after capture | Phase 8 accountant/provider approval |
| Ledger | Pre-completion capture liability, recognize at approved completion | Chart of accounts approval |
| Support/warranty | Staffed hours and service-specific rework rules | Founder/specialist approval before advertised terms |
| Runtime | Proposed internal objectives and compatibility window in runbooks | Measured pilot and founder acceptance |
| AI | All runtime roles deferred beyond pilot; later candidates only, no new provider | Actual terms, evaluations, budget before enablement |
| Security | Data retention and emergency procedures not yet fixed | Qualified legal/safety review |
No numerical threshold in audit supplements is a measured result. The version remains blueprint v0.1; implementation phases and product release versions are separate.

## Founder-approved audit revision — 2026-12-02
Approved documentation direction: [ADR-001](decisions/ADR-001-lean-pilot.md) and [delivery plan](plan.md). Keep core architecture and separate apps; deliver a bounded end-to-end journey before advanced automation. Five critical-flow locales remain required. Pilot dispatch is founder-assisted eligible rotation; weighted fairness and runtime AI are deferred. Admin starts with operational queues; full marketing and specialized editors are later extensions. Immediate booking requests remain disabled until capacity and staffed response are demonstrated.

New launch decisions still required: actual catalogue/scope limits and follow-up policy; shared-pool pending demand limits and confirmation deadline; time-changing quotation behavior communicated to users; acceptable source-specific recovery loss and independent evidence mechanism; enabled payment method(s); real worker login/offer usability. Existing fee, commission, offer timeout, provider, legal, tax and spending defaults remain proposals. Approval of this revision is not approval of numerical defaults or production release.
