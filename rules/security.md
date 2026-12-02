# Security rules
Canonical specification: [docs/security-quality.md](../docs/security-quality.md).

## Mandatory
Deny by default, MFA admin, least privilege, private KYC, signed webhooks, secure auth, rate limits, no secrets or real PII in commits/logs/AI. Stop for unresolved critical security issues.

## Acceptance evidence
Threat model review, unauthorized cross-role/object tests, scan and incident drill.

If a requirement conflicts with the approved plan or security invariants, stop and ask Michael; founder approves contract/scope changes.

## Implementation enforcement
Read `docs/security/security-controls.md`. Data classification, field/role auth, secure recovery, restricted uploads, token revocation, supply chain and incident runbook mandatory. Deny client business table grants, redact logs/AI, no production access. No claimed compliance certification.
