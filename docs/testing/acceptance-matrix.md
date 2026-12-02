# Test strategy and release acceptance
These are required future implementation tests, not completed results. Use Vitest, fast-check, Testcontainers/real PostgreSQL, Fastify inject, Playwright, Maestro, k6 when applicable. Each task references requirement IDs and exact evidence: commit SHA, command, environment, fixture seed, pass/fail, remaining risk. Never use mocked DB to prove concurrency; synthetic fixtures only. Unit test deterministic rules, integration test DB constraints/permissions, E2E actual customer/partner/admin, fault injection crash/retry, simulation fairness, load tests with measured resource limits. UI tests cover loading/empty/denied/error/offline/stale, all five locale critical paths. Independent reviewer verifies scope and evidence.

| ID | Acceptance / negative case | Workstream (legacy phase ID) |
|---|---|---|
| T01 | Workspace reproducible, lockfile, actual builds, CI, agent scope and preview/dev device | 0 |
| T02 | Schema migration, grants, PostGIS/btree_gist, SDK generation and boundaries | 1 |
| T03 | Google/email sessions, revoked token, account linking/recovery, admin MFA, cross-role/IDOR | 2 |
| T04 | Admin zone/service publish race, boundary point, overlap priority, stale price, unsupported request consent | 3 |
| T05 | Unapproved partner denied, restricted KYC, skill/availability/suspension races | 4 |
| T06 | Quote expiry, duplicate booking, slot race, reschedule keeps prior valid reservation | 5 |
| T07 | 10 simultaneous accepts, different bookings same partner, offer cap, lease fencing, config disable/cancel/expiry vs accept, fairness simulation | 6 |
| T08 | Start/complete version rules, extra quote stale approval, customer PIN rate limit/dispute | 7 |
| T09 | Capture before completion, duplicate webhook, refunds/chargeback, unknown transfer, cash debt, ledger balance | 8 |
| T10 | Admin field/role permissions, config rollback, emergency pause, audit, masked export | 9 |
| T11 | Human escalation and P0 without AI, authorized messaging, profile access and offline | 10 |
| T12 | Five locale critical flows, ICU keys/variables, native font and mixed search, notification duplicate/out-of-order and outage | 11 |
| T13 | Gemini/Groq eligible fallback, no quota, prompt injection, denied tools, approval replay, kill switch | 12 |
| T14 | Public website SEO, actual supported area, no sensitive HTML/analytics, cache outage | 13 |
| T15 | Full installed-app E2E, concurrency repeated seeds, real load/failure, restore, security review | 14 |
| T16 | Approved live low-value transaction, real pilot access, founder sign-off, support/safety drill | 15 |
| T17 | Pilot actual metrics, defects addressed, feedback and expansion decision | 16 |
Phase IDs are stable workstream references, not execution order; use delivery gates in [plan](../plan.md). Confirm scope against that plan; requirement and test ownership live in HQ. No release with unresolved critical security, financial integrity, safety or duplicate assignment defects. Other risks documented with owner and approval. Actual test counts depend on implementation, don't fabricate coverage percentage.

## Added acceptance and scope rules
| ID | Required evidence / negative cases | Workstreams / delivery gate |
|---|---|---|
| T18 | Concurrent last admission allowance; overlapping zones/services share supply; expired request cannot accept; cancel/expiry/accept release once; worker crash recovery; supply loss stops intake without deleting active jobs | 5, 6, 9 / C–D |
| T19 | Duration-changing quote versus next booking/reschedule/cancel in both orders; price and reservation commit together or neither; stale consent denied; original scope preserved; separately confirmed follow-up | 5, 7, 8 / C–D |
| T20 | Restore with post-backup capture/refund, cash evidence, approved time extension, missing storage and prior external effect; reconciled-through watermarks; no duplicate replay; actual RPO/RTO recorded | 14 / D |
| T21 | Five prototypes observed with actual customers/workers; worker login/notification behavior; price and requested/confirmed comprehension; extra-time conflict; accessible five-locale installed-app evidence | 1, 4, 14 / A and D |

T07 pilot uses simple rotation, safe manual override and basic offer audit plus all integrity races; weighted simulation is required only before enabling weighted policy. T09 tests every enabled payment method and ledger; disabled provider paths are explicitly deferred. T10 pilot covers essential operational commands, permissions, audit and typed configuration; advanced UI deferred. T11 requires human tickets/safety even without chat/reviews/AI. T12 covers five critical-flow locales and durable notifications; translation CMS not required. T13 is deferred with runtime AI absent/disabled; core journey must work without any model credentials. T14 covers minimal truthful public/policy surface; full SEO later. T15/T16 require all applicable pilot checks including T18–T21, not completion of deferred product inventory. Record each deferred test and feature flag as deferred, never passed or waived. T17 records actual founder intervention and economics before expansion.
