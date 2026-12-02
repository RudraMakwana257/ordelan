# Security, quality and UX gates
## Threat model
| Threat | Mandatory control / evidence |
|---|---|
| Account takeover | Managed auth, session revocation, verified email, admin MFA, rate limit, secure device storage, reauth for sensitive changes |
| IDOR / privilege escalation | Deny-by-default server authorization per object/action; cross-user/role negative tests |
| Double accept/payment/refund | Real DB constraints and idempotent transactions; signed webhooks and reconciliation |
| Malicious uploads | Private buckets, size/type allowlist, content inspection/quarantine, short-lived signed URLs, no public KYC |
| Injection / XSS | Parameterized SQL, validation, safe rendering, CSP on web, no raw AI HTML |
| OTP abuse | Per-IP/account/device rate limits, cooldown, capped retries, expiry, provider budget, no enumeration |
| Secret leakage | Server-only keys, secret scan, logs redacted, separate environments, rotate on incident |
| AI prompt injection | Data/tool separation, schema validation, per-tool authorization, approval hash, no sensitive raw data |
| Insider abuse | Scoped permissions, MFA, reason/audit, no direct financial editing, future maker/checker |
| Fraudulent completion | Customer confirmation or short-lived PIN, evidence and dispute process, no automatic punitive score |
| Data loss | Managed backups, encrypted exports when approved, restore drill, retention and recovery runbook |

Use OWASP ASVS/MASVS as review references, not certification claims. TLS, strict CORS, CSRF protection for cookie sessions, secure cookies, token issuer/audience/expiry validation, no tokens in URLs/logs. Backend owns every business write; DB credentials least privilege, revoke public grants and client access to private schemas, RLS where exposed through managed APIs; test grants/policies. No direct frontend privileged SDK. Keep user identity independent from auth provider; never merge accounts solely by unverified email/phone. Contact verification not identity/skill verification. Supabase Auth email delivery and optional Indian SMS provider must be tested; confirm DLT, pricing, consent and recovery before activation. Apple login requirements checked before iOS release. KYC retention, lawful basis, deletion, tax records and grievance process approved by qualified advisor. No real customer data in test or AI development.

## Original design system
Brand TBD; use curated original references and founder-approved tokens (color, type, spacing, radius, elevation, motion), no copied competitor identity, random gradients/glass, generic AI filler, fake reviews or unavailable actions. Mobile customer tabs Home/Services/Bookings/Profile; partner Home/Jobs/Earnings/Profile. Profile support plus active job shortcut. Customer: browse without unnecessary sign-in where safe, choose address, see inclusions/price, slot, confirm, track, approve extras, complete, review. Partner: clear earnings and expiry, one primary job action, status and connectivity, working hours, settlement detail. Admin: dense but readable queues, filters, reasoned actions, destructive confirmations, keyboard access. Design all loading/empty/error/offline/denied/success states. Screen reader labels, focus order, contrast, dynamic type, ~48dp mobile targets, WCAG 2.2 AA target for web. Test Gujarati/Hindi text expansion and low-end Android real device. No claim of accessibility compliance until tested.

## Language architecture
Use i18next + ICU/Intl with locale registry; stable message keys, variables not string concatenation, pluralization, dates/currency/timezone. Initial en, hi, gu, hi-Latn, gu-Latn (product-defined Romanized variants, not guaranteed OS locales). Explicit user selection; persist profile/device preference; fallback to reviewed English when missing, optionally same-language native script if user chooses. Bundle critical UI and offline safety content; dynamic catalogue/FAQ/notification versions fetched and cached. Admin draft/review/publish with completeness checks; no raw translation key displayed. Human review payment/legal/safety translations. Curated transliteration/synonyms search; IndicTrans2/IndicXlit optional offline tooling only, verify licenses and quality; no third runtime AI provider. New locale may require font/native build/RTL testing. Translation failures cannot stop booking. Test scripts, mixed language, long text, missing keys, interpolation safety and layout direction.

## Testing matrix
Unit pure rules (Vitest), property tests (fast-check), real PostgreSQL integration (Testcontainers or approved isolated DB), HTTP Fastify inject, web Playwright, mobile Maestro/dev build, k6 for measured load. Contract generation and import boundary checks in CI. For each feature include positive, denied, invalid, stale, retry and provider failure paths. Assignment simulation compare opportunity distribution and completion against baseline; use fixed seeds and report distributions not just averages. Real concurrent tests with independent connections; kill worker before/after commit; duplicate/out-of-order webhooks; auth cross-role; restore backup to isolated environment; mobile offline/reconnect; five locale screenshots; no mock success in pilot. Security/data integrity defects block release. Record commands, environment, commit, results and gaps; never claim passed unless executed.

## Detailed implementation supplements
[Security controls](security/security-controls.md), [design system](design/design-system.md), [localization lifecycle](localization/language-lifecycle.md), [acceptance matrix](testing/acceptance-matrix.md).
