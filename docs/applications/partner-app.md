# Service partner app — screen-level MVP contract

**Delivery scope:** [plan](../plan.md) governs pilot versus deferred features.
Tabs Home / Jobs / Earnings / Profile. Prioritize simple local language, large touch targets, one primary job action, readable net earnings and low-bandwidth operation. Only approved active workers receive offers. Every command reauthorized server-side; offline display never constitutes acceptance. No hidden penalties or forced work.

| Screen | Data and primary action | Error/offline/acceptance |
|---|---|---|
| Welcome/login | Locale, Google/email, optional verified phone | Verified identity contact not skill approval; session recovery tested |
| Application | Name/contact, skills, experience, service zones, consent | Draft resumable; private fields protected; explain manual verification |
| Document upload | Approved document types, signed upload intent, status | Quarantine/scan; no public object URL; retry without duplicate document |
| Verification | Pending/approved/rejected, reason and appeal | Pending worker cannot receive jobs; no AI decision |
| Home/work status | Available toggle, working hours, next job, current status | Toggle cannot cancel confirmed jobs; server-time state |
| Offers inbox | Approximate area, task, estimated time, net pay, commission, deadline | Fetch authoritative status; expired/lost race clear, no penalty; cap enforced |
| Offer detail | Scope, expected earnings, travel estimate, accept/decline | Concurrent loser sees already assigned; offline acceptance disabled |
| Jobs | Upcoming/active/history and status | Cached confirmed job read only; stale indicator |
| Confirmed job detail | Exact address only when authorized, contact, scope, support | Access revoked after allowed window/assignment end; external map deep link optional |
| En route/arrive/start | Server state machine and timestamps | Retry only safe idempotent command; no GPS tracking promise |
| Additional quotation | Itemized labour/material, evidence, customer approval status | No extra work until approved; expired/stale quote rejected |
| Completion | Customer PIN/confirmation, actual approved work, payment status | Disputed work to support; no self-confirmed fake completion |
| Earnings | Gross labour, commission, materials/tips, adjustments, net | Separate expected vs earned vs paid; no fictitious cash payout |
| Settlement detail | Period, reference, obligations, status, dispute | Unknown transfer stays pending; read-only bank info masked |
| Opportunity/performance | Own eligible opportunities, offers, declines, lost races, earnings/hour and explanation | No competitor PII; neutral new-worker priors; appeal link |
| Availability | Working hours, leave, zones/skills request | Guarded schedule change; conflicts shown; no unsafe overlapping jobs |
| Profile/security | Contact, skill verification, preferences, masked payout details, logout | Sensitive changes reauth/manual approved workflow; no direct bank overwrite |
| Help & Support | FAQ, AI optional, job/earnings complaint, ticket/human contact | AI outage fallback, explicit status; support inside profile and job detail |
| Safety | Report unsafe location/customer, emergency guidance | Decline unsafe job without punitive inference; no waiting for AI |

Pre-offer screen excludes exact home address/phone; full address available only to assigned worker when needed and removed from local cache on assignment end. If network drops mid-job, read cached details, show connection and allow drafting non-sensitive notes; do not queue stale accept, payment or completion blindly. Reconnect refreshes version then user confirms if intent still valid. Test cheap Android phone, expired offers, 10 concurrent accepts, overlapping jobs, decline, reassignment, quote, cash/online settlement and support escalation; verify UI communicates why a job was not assigned without revealing other workers.

## Pilot UI subset
Prioritize verified onboarding, login validated with real workers, availability, offer acceptance, current job actions, quote/time changes, completion, earnings and human support. Detailed opportunity dashboards, rich chat/reviews and AI are deferred; basic own offer history and explanation remain. Test background/closed app delivery, expired offers and founder-assisted contact before fixing the timeout. Show proposed extra duration and conflicting commitments; no extra work while awaiting approval/capacity. Never label a missed notification as a voluntary decline.
