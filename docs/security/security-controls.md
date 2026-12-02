# Security, privacy and trust boundary specification
Baseline [security and quality](../security-quality.md); security is enforced at server, database and deployment boundaries. No compliance certification claimed. Treat customer homes, worker livelihoods, payments and physical visits as high-impact contexts.

| Classification | Examples | Access and retention |
|---|---|---|
| Public | Approved service and coarse zone, public professional profile | Public projection only, remove/archive per policy |
| Internal | Aggregate metrics, configuration drafts, redacted logs | Staff role only, no public exposure |
| Confidential | Account contacts, booking address, messages, payment references | Owner/current assigned partner only when needed, scoped staff; access audited |
| Restricted | KYC images, bank data, safety evidence, auth secrets | Private storage, minimum authorized role, step-up where appropriate; never free AI, logs, exports or dev |
Retention durations and lawful basis are launch blockers for qualified review; record purpose, owner, deletion trigger, legal hold and backup expiry per data class. Account deletion: verify request, revoke sessions, cancel/resolve active obligations, anonymize or delete eligible data, retain legally required financial/safety records under restricted access; report status and exception. No hard-delete ledger. Backups encrypted, expiry documented, restore process reapplies deletion policy.

## STRIDE review
| Threat category | Representative risk | Required mitigation / test |
|---|---|---|
| Spoofing | OAuth token replay, fake partner, OTP abuse | Issuer/audience/expiry validation, secure auth flow, MFA, KYC skill checks, rate limits, revoked session negative test |
| Tampering | Client price edits, webhook forgery, race on quote | Signed verified webhook, server quote, transactions, idempotency, amount mismatch test |
| Repudiation | Denied acceptance or refund approval | Audit actor/request/version, immutable journal/history, no raw sensitive audit payload |
| Information disclosure | IDOR, KYC public URL, exact address pre-offer | Object/field auth, private storage, short-lived signed URL, cross-role tests and cache clearing |
| Denial of service | OTP flood, model quota, dispatch overload | Per actor/IP/device limits, backpressure, isolated queues, budget caps, degraded modes |
| Elevation | Staff role escalation, model unrestricted tools | Deny-by-default permission, reauth, scoped identities, no SQL tool, role tests |

## Authentication and account lifecycle
Google and verified email OTP through managed provider, optional phone OTP after actual vendor/DLT/price and abuse review. Login contact verification is not worker vetting. Use OAuth PKCE and approved redirect URI/deep-link allowlist, no tokens in URL/logs; verify native session flow in dev. No account merge solely by email/phone claim; explicit reauth to both identities or verified recovery. Internal user UUID independent of provider subject. Mobile SecureStore or approved equivalent; web secure HttpOnly/SameSite cookies if cookie session used, CSRF and origin checks, otherwise secure token architecture reviewed. Admin invite only + TOTP MFA with backend assurance level validation; role/critical action step-up, no MFA bypass. Device/session list and revoke where provider supports; logout clears local cache; role revocation checked for privileged commands, not stale JWT role claims. Recovery through verified channels, generic responses, rate limits and documented founder-assisted exceptional process with evidence, audit and notification. Bank/contact changes separate reauth and verification; no change via AI. No insecure custom OTP to avoid cost.

## API, upload and mobile controls
Validate all DTOs incl nested objects, reject mass assignment, bound body/file size/pagination, param SQL, CSP/safe rendering, exact CORS allowlist. Private upload intent scoped to actor/object, content sniff and scan/quarantine before read/approval, deny executables, strip metadata where safe, no public bucket or arbitrary URL fetch. Signed URLs short-lived and only after auth; audit restricted reads. Mobile no secret in app bundle, minimal local data, avoid sensitive notifications, verify deep links, disable unsafe debug logs in release, permissions requested only when needed. Backend enforces service/booking state despite modified client. Provider webhooks verify raw signature, account/currency/amount, replay dedup; no card data storage. Access to production DB/secrets founder-controlled, no development agents. Dependency lockfile, secret scan, container/dependency scan, least-privilege CI token, pin reviewed actions, no untrusted PR secrets. Review actual vulnerabilities and patch SLA (critical before release, others tracked), no blanket bypass.

## Incident response
P0 safety/emergency separate from security outage. Security incident: stop affected action, revoke leaked credentials/sessions, preserve restricted evidence and timestamps, determine scope, restore from trusted state, notify affected parties/authority where legally required with specialist review, document root cause and regression test. Founder escalation channel independent of affected AI. Access review before pilot and periodically; remove stale staff accounts. Run synthetic incident drill and OWASP ASVS/MASVS-informed checks; record actual findings, no invented pass. Serious safety complaint never resolved solely by algorithm or AI.
