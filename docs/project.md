# Product specification — pilot V1
## 1. Vision and scope
**Ordelan** is the founder-approved working brand, pending the registration and legal gates in [ADR-002](decisions/ADR-002-brand-and-domain.md). Affordable, trusted local home services with fair partner earnings and sustainable platform economics. Solo founder with 40–50 existing pilot customers. Carpenter primary; plumber and electrician secondary, enabled only with vetted supply. Bopal, South Bopal, Satellite and ISCON areas in Ahmedabad; precise approved polygons required. Unsupported areas collect consented demand requests, not bookings. Two Expo apps (Ordelan customer and Ordelan Partner), Next.js marketing and separate admin/support web. No subscriptions, AI diagnosis, continuous GPS, national launch or microservices in pilot.

## 2. Core journey
Customer signs in, chooses language/address, sees eligible catalogue and price/inspection terms, selects slot, confirms quote and request. Server checks serviceability and capacity, dispatches, partner accepts, travels, starts, submits extra quote if needed, customer approves, service is completed with customer confirmation or disputed, payment reconciled, settlement recorded, review/support available. If no supply, offer alternatives or cancel/release payment. Never promise arrival without confirmed data. Partner application approved manually before jobs. Founder can intervene through the same domain commands.

## 3. Stack and environment
See architecture.md and decisions.md. Local/test/staging/prod isolated; no production access for development agents. Preview web/API and mobile dev builds with synthetic fixtures. One centralized backend, separate workers; no direct mobile writes to DB.

## 4. Release gates
Actual installed apps and integrated backend, real booking and manual assignment, no duplicate acceptance, complete payment/settlement reconciliation, support escalation, reviewed translations, accessibility, backup restore, and safety procedure exercised. Start invite-only. No paid service or public launch until relevant provider and regulatory gates cleared.

## 5. Roles and economics
Customer own bookings/addresses/tickets; approved partner own jobs/earnings; admin invite-only MFA. Founder may provision support, operations, verification, finance and read-only analyst roles later. Agent identities separate and narrowly scoped. Commission target 10–15% on eligible labour (proposed initial 12%); tips and approved materials excluded unless explicitly approved otherwise. Final taxes, payment handling, minimum visit fee, cancellation and payout terms founder-approved before live. Track gross booking value, commission, worker net, variable cost, contribution and allocated fixed costs separately. No guarantee of equal earnings or volume.

## 6. Features
| ID | Behavior and acceptance |
|---|---|
| F01 Public marketing | Home, catalogue, service area, partner join, contact, app links, FAQ, policies, local SEO from approved service/zone records; no fake reviews or unsupported claims. |
| F02 Identity | Google + verified email OTP; Apple equivalent if required for iOS. Optional phone OTP behind feature flag after compliance/provider review; collect contact number with verification status. Partner manual identity/skill checks; admin TOTP MFA, no public admin signup. Session revoke, recovery, account deletion workflow. |
| F03 Catalogue and zones | Hierarchical services, skills, fixed/visit/quote/hourly/quantity types, duration and price versions, inclusions/exclusions, enabled flags. Geographic point-in-polygon, boundary inclusive, explicit zone precedence; admin publishes validated polygons. Unsupported area interest with consent and deduplication. |
| F04 Partner | Onboarding, private documents, skills and assessment, zone and working hours, leave, online availability, job offers, earnings breakdown, payout status, support. Show approximate location before confirmation, actual address after acceptance. |
| F05 Booking | Quote snapshot with expiry, scheduled slots, request status, dispatch, cancellation/reschedule, status timeline, history, notifications; immediate booking means request, not guaranteed acceptance. |
| F06 Job execution | En route/arrived/start/complete commands, quote revisions with approval before work, material evidence, completion PIN or authenticated customer confirmation; disputes and manual exception trail. |
| F07 Payments | Cash and provider-backed online method only after readiness. Separate payment/settlement states; cash recorded and reconciled, commission receivable tracked, no fictitious cash payout; verified webhooks and refunds. |
| F08 Reviews | One review per completed booking per side where enabled; edit/version policy, report moderation, no fabricated ratings. |
| F09 Support/safety | Profile → Help & Support plus active booking shortcut; FAQ, ticket, AI optional, human escalation, report incident, private evidence. See admin-ai.md. |
| F10 Admin | All operational settings and workflows listed in admin-ai.md; auditable permissions, no arbitrary edits to financial history or state. |
| F11 Localization | English, Hindi, Gujarati, Hinglish, Gujlish; keys and reviewed packs, dynamic translated catalogue, synonyms. Future locale registration. |
| F12 Analytics | Booking funnel, failure reason, per-partner opportunity fairness, net earnings, cost, demand, support SLA, error alerts; no raw PII in analytics. |
| F13 Automation | Durable dispatch, expiry, reconciliation, notification, daily summary; Gemini primary, Groq fallback optional, free-only default. |

## 7. Data and 8. API
See [contracts.md](contracts.md) for ownership, invariants, states and command surface. Implementation schema and generated OpenAPI approved in Phase 1 and extended per phase.

## 9. Security
See security-quality.md; backend authorization on every command and read, least privilege, verified provider events, private KYC, no unreviewed sensitive AI processing.

## 10. Repo layout
apps/customer-mobile, apps/partner-mobile, apps/marketing-web, apps/admin-web, apps/api, apps/worker; packages/contracts, api-client, database, design-tokens, ui-mobile, ui-web, localization, test-utils, config; infrastructure; docs; agents. Create packages only when consumed. Root AGENTS.md governs all; scoped AGENTS.md may add stricter rules.

## 11. Environment names (proposed)
DATABASE_URL, DATABASE_MIGRATION_URL, SUPABASE_URL, SUPABASE_ANON_KEY, AUTH_JWKS_URL (or verified issuer config), STORAGE_SERVER_KEY, GEMINI_API_KEY, GROQ_API_KEY, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, EMAIL_API_KEY, EXPO_ACCESS_TOKEN if needed, SMS_PROVIDER_KEY if enabled. Client receives only API base URL and documented public auth identifiers. Separate env per app; `.env.example` names only. Phase 0 validates actual variables and scripts.

## 12. Explicit exclusions
No guaranteed 24/7 staffed support, automatic unsafe refunds/suspension, unrestricted AI, paid fallback without approval, general workflow builder, raw admin database editor, microservices, Kubernetes, live GPS, complex routing or AI matching initially.

## 13. Design
Original brand, shared tokens, native-friendly layout, simple local language, no Urban Company visual copying. Customer tabs Home/Services/Bookings/Profile; partner Home/Jobs/Earnings/Profile; support inside Profile and booking/job details. Admin desktop-first accessible responsive. See security-quality.md.

## 14. Detailed specification index
- [Architecture](architecture.md), [data and APIs](contracts.md), [assignment and fairness](assignment.md), [scheduling and serviceability](algorithms/scheduling-serviceability.md), [booking/support lifecycle](algorithms/lifecycle-support.md), [financial workflows](business/financial-workflows.md), [admin and AI](admin-ai.md), [security, localization and UX](security-quality.md), [decisions](decisions.md), [plan](plan.md). The grouped files are canonical; the `rules/` directory gives implementation-specific requirements.

## 15. Audit-expanded specifications (v0.1)
The following normative supplements expand the grouped documents. Read the exact relevant sections before each phase. If there is a conflict, stop and resolve with Michael/founder, never silently choose.
- [Module boundaries](architecture/module-boundaries.md), [technology validation](architecture/technology-decisions.md).
- [Allocation fairness](algorithms/allocation-fairness.md), [concurrency](algorithms/concurrency.md), [finance edge cases](business/finance-edge-cases.md).
- [Customer app](applications/customer-app.md), [partner app](applications/partner-app.md), [admin platform](applications/admin-platform.md), [marketing](applications/marketing-website.md), [design system](design/design-system.md).
- [Localization lifecycle](localization/language-lifecycle.md), [AI agent operations](ai/agent-operations.md), [security controls](security/security-controls.md).
- [DevOps runbooks](devops/operations-runbooks.md), [quality/pilot operations](operations/quality-and-pilot.md), [acceptance matrix](testing/acceptance-matrix.md), [traceability](requirements-traceability.md).
These specifications do not include implemented code, completed designs, real translations or executable migrations. New proposed thresholds require founder approval and tests.

## 16. Approved pilot scope and delivery precedence
The 2026-12-02 founder-authorized revision in [ADR-001](decisions/ADR-001-lean-pilot.md) and [plan](plan.md) governs delivery order and pilot/deferred scope. The F01–F13 inventory is the product direction, not a requirement to ship every feature before learning from customers. Stable Phase IDs identify workstreams rather than a strict numeric sequence.

Pilot: small bounded carpenter catalogue/inspection visits, verified supply, scheduled requests with bounded admission, simple eligible rotation/founder intervention, small customer/partner apps, essential admin, approved payment method(s) and ledger, human support/safety, five-locale critical flows and minimal truthful public/policy pages. Deferred: weighted matching, earnings-based ranking, runtime AI, rich chat/reviews, advanced staff/configuration/translation editors, full marketing SEO, immediate requests until validated, and multi-visit/custom jobs. Do not weaken safety, financial integrity, authentication or recovery to reduce scope. Choose live payment method(s) explicitly; disabled methods are deferred, never marked tested.

Validate task boundaries, maximum duration and follow-up handling before advertising a service. Extra work that changes duration requires atomic approval and capacity reservation. Demand admission and request expiry are separate from assignment confirmation. Track founder intervention minutes per booking alongside contribution, partner net/time, completion, complaints and repeat use.
