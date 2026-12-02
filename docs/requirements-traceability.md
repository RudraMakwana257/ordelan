# Requirements traceability — blueprint v0.1
All rows are specified, not implemented or passed. IDs identify requirement groups; Michael maps them to HQ task IDs and actual test evidence before marking done. Phase numbers are stable 0–16 workstream IDs; delivery gates and pilot/deferred scope follow the revised plan, not numerical phase order. Proposed defaults and unresolved approvals are listed in `decisions.md`. Do not infer that a referenced specification proves production readiness.

| ID | Requirement | Specification | Phase | Acceptance IDs |
|---|---|---|---|---|
| PROD-01 | Pilot, carpenter primary, plumbing/electrical, four areas, 40–50 users | [project.md](project.md) | 0, 15 | T01, T16 |
| PROD-02 | Two mobile apps, two web apps, founder operation | [project.md](project.md) | 0, 15 | T01, T16 |
| ECON-01 | Affordable prices, 10–15% commission target, fair earnings, positive contribution | [business/financial-workflows.md](business/financial-workflows.md) | 3, 8, 16 | T04, T09, T17 |
| ECON-02 | Material and tip rules, snapshot, cost reporting | [business/finance-edge-cases.md](business/finance-edge-cases.md) | 8 | T09 |
| DEV-01 | JSM HQ and Codex, no runtime dependency, founder approval, task lanes | [../CLAUDE.md](../CLAUDE.md) | 0–16 | T01, T15 |
| DEV-02 | Strict TS, rules, independent reviews, no fictitious tests | [../AGENTS.md](../AGENTS.md) | 0–16 | T01, T15 |
| ARC-01 | Loose coupling, cohesion, public module ports, dependency graph | [architecture/module-boundaries.md](architecture/module-boundaries.md) | 1, 14 | T02, T15 |
| ARC-02 | Add/modify/disable/remove, compatible migration and flag drain | [architecture/module-boundaries.md](architecture/module-boundaries.md) | 1, 9, 14 | T02, T10, T15 |
| ARC-03 | Lean stack, exact version and provider compatibility validation | [architecture/technology-decisions.md](architecture/technology-decisions.md) | 0 | T01 |
| ARC-04 | Fault isolation, shared DB risks, independent worker, queue recovery | [architecture.md](architecture.md) | 1, 14 | T02, T15 |
| AUTH-01 | Google/email, optional low-cost SMS, provider-independent identity | [security/security-controls.md](security/security-controls.md) | 2 | T03 |
| AUTH-02 | Admin invite and MFA, account recovery and revoke | [security/security-controls.md](security/security-controls.md) | 2 | T03 |
| LOC-01 | Dynamic locations, boundary inclusion, consented unsupported-area requests | [algorithms/scheduling-serviceability.md](algorithms/scheduling-serviceability.md) | 3 | T04 |
| CAT-01 | Dynamic service catalogue, prices, duration and skills | [project.md](project.md) | 3 | T04 |
| PAR-01 | Partner onboarding, verification, skill, availability, private documents | [applications/partner-app.md](applications/partner-app.md) | 4 | T05 |
| BKG-01 | Scheduled and immediate requests, quote and capacity validation | [contracts.md](contracts.md) | 5 | T06 |
| BKG-02 | Reschedule preserves previous booking, no false confirmation | [algorithms/scheduling-serviceability.md](algorithms/scheduling-serviceability.md) | 5 | T06 |
| ASN-01 | Eligibility first, pilot rotation and audited manual selection; weighted scoring deferred | [assignment.md](assignment.md) | 6 | T07 |
| ASN-02 | Basic offer audit/rotation and no decline penalties; value bands/weighted diagnostics deferred | [algorithms/allocation-fairness.md](algorithms/allocation-fairness.md) | 6 | T07 |
| ASN-03 | One confirmed partner, no overlapping reservations, first valid acceptance | [algorithms/concurrency.md](algorithms/concurrency.md) | 6 | T07 |
| ASN-04 | Concurrent multi-booking offer cap, stable opportunity episode, fenced leases | [algorithms/allocation-fairness.md](algorithms/allocation-fairness.md) | 6 | T07 |
| ASN-05 | Offer expiry, cancel/accept, suspend and policy publish races | [algorithms/concurrency.md](algorithms/concurrency.md) | 6 | T07 |
| ASN-06 | Manual assignment same safety/acceptance, replacement and no supply | [assignment.md](assignment.md) | 6 | T07 |
| JOB-01 | Status transitions, extra quote, completion PIN and dispute | [algorithms/lifecycle-support.md](algorithms/lifecycle-support.md) | 7 | T08 |
| FIN-01 | Cash/online, verified webhook, liability before recognition, immutable ledger | [business/finance-edge-cases.md](business/finance-edge-cases.md) | 8 | T09 |
| FIN-02 | Refund cap, settlement, chargebacks, negative balances and uncertainty | [business/finance-edge-cases.md](business/finance-edge-cases.md) | 8 | T09 |
| ADM-01 | Dynamic config, prices, commission, fairness, zones, feature flags, pauses | [applications/admin-platform.md](applications/admin-platform.md) | 3, 9 | T04, T10 |
| ADM-02 | Founder queues, scoped roles, staff, audit, export, rollback | [applications/admin-platform.md](applications/admin-platform.md) | 9 | T10 |
| SUP-01 | Profile and booking support, human escalation, multilevel SLA | [admin-ai.md](admin-ai.md) | 10 | T11 |
| SAFE-01 | P0 independent alert, service quality, rework and specialist review | [operations/quality-and-pilot.md](operations/quality-and-pilot.md) | 10, 15 | T11, T16 |
| COM-01 | Scoped messaging, notification retry, reviews and fraud flags | [algorithms/lifecycle-support.md](algorithms/lifecycle-support.md) | 10, 11 | T11, T12 |
| UX-01 | Original design and accessible screen states, actual pilot usability | [design/design-system.md](design/design-system.md) | 1, 2–14 | T03, T15 |
| UX-02 | Customer flow, profile support, offline and real app | [applications/customer-app.md](applications/customer-app.md) | 2–14 | T06, T08, T15 |
| UX-03 | Partner jobs, net earnings, fair offers, simple workflow | [applications/partner-app.md](applications/partner-app.md) | 4–14 | T05, T07, T09, T15 |
| I18N-01 | Five locales, extensible registry, reviewed packs, mixed search | [localization/language-lifecycle.md](localization/language-lifecycle.md) | 11 | T12 |
| AI-01 | Gemini primary, Groq fallback only, free-only conditional, no critical dependency | [admin-ai.md](admin-ai.md) | 12 | T13 |
| AI-02 | Role-specific agents, restricted tools, approvals, evaluations, kill switch | [ai/agent-operations.md](ai/agent-operations.md) | 12 | T13 |
| WEB-01 | Public marketing, local SEO, truthful availability, partner recruitment | [applications/marketing-website.md](applications/marketing-website.md) | 13 | T14 |
| SEC-01 | Server authorization, private KYC, data classification, supply chain, incidents | [security/security-controls.md](security/security-controls.md) | 1–14 | T02, T03, T05, T15 |
| REL-01 | CI/CD, backup/restore, runbooks, measured SLOs, compatibility | [devops/operations-runbooks.md](devops/operations-runbooks.md) | 0, 14 | T01, T15 |
| QA-01 | Property, concurrency, simulation, failure, real device, security tests | [testing/acceptance-matrix.md](testing/acceptance-matrix.md) | 0–16 | T01–T17 |
| LAUNCH-01 | Actual approved legal/provider/zone/price/safety gates, invite pilot | [decisions.md](decisions.md) | 15 | T16 |
| GROW-01 | Measure quality, fairness, margin, retention before expansion | [operations/quality-and-pilot.md](operations/quality-and-pilot.md) | 16 | T17 |

The [acceptance matrix](testing/acceptance-matrix.md) defines the tests. Every new requirement or changed default updates the canonical spec, this matrix, affected plan references and an ADR when needed; founder approves changes. No status duplicated from HQ.

## Audit revision requirements
| ID | Requirement | Canonical specification | Workstreams | Acceptance |
|---|---|---|---|---|
| BKG-03 | Shared-pool admission, pending deadlines and bounded intake | [scheduling](algorithms/scheduling-serviceability.md) | 5, 6, 9 | T18 |
| JOB-02 | Atomic scope/price/time approval and safe follow-up | [scheduling](algorithms/scheduling-serviceability.md) | 5, 7, 8 | T19 |
| REL-02 | Lost-interval recovery and external-effect reconciliation | [runbooks](devops/operations-runbooks.md) | 14 | T20 |
| UX-04 | Five validated task prototypes and device comprehension | [design](design/design-system.md) | 1, 4, 14 | T21 |
| OPS-01 | Bounded service scope and founder intervention economics | [pilot operations](operations/quality-and-pilot.md) | 3, 16 | T17, T21 |
| SCOPE-01 | Early complete journey; explicit deferred AI/weighted/admin/marketing scope | [plan](plan.md), [ADR-001](decisions/ADR-001-lean-pilot.md) | 0–16 | Applicable T01–T21 |

AI-01/02 and advanced portions of ASN-01/02, ADM-01/02, COM-01 and WEB-01 are deferred per plan.md; safety/basic support, basic offer audit, minimal public policies and all relevant integrity/security requirements remain pilot gates. Five locales are retained, with tools/editors deferred rather than critical translations.
