# ADR-005 — Local API authentication foundation

Gate B, workstream 2. GBM-T03 covers the local verification and authorization slice of AUTH-01, AUTH-02, SEC-01 and T03.

## Provider contract

- Supabase issues user access JWTs with an `iss` ending in `/auth/v1`. Public verification keys for asymmetric signing are at `/.well-known/jwks.json` under that issuer. Supabase documents ES256 and RS256 asymmetric signing and a legacy HS256 mode. This boundary accepts ES256 and RS256 only. [Supabase JWT guide](https://supabase.com/docs/guides/auth/jwts)
- Authenticated user tokens have an `authenticated` audience. The `sub` is the provider user UUID, `session_id` is the provider session UUID, and `iat` and `exp` are Unix timestamps in seconds. The session UUID correlates to the provider's current session record. A valid signature and expiration alone do not establish an active session. [Supabase claims](https://supabase.com/docs/guides/auth/jwt-fields) · [Supabase sessions](https://supabase.com/docs/guides/auth/sessions)
- AAL1 indicates primary authentication and AAL2 indicates additional factor verification. Supabase documents that factor unenrollment can leave an existing token at AAL2 until refresh, with sign-out as the immediate downgrade path. Before rollout, verify the managed TOTP flow and timely session invalidation on unenrollment and revocation. [Supabase MFA guide](https://supabase.com/docs/guides/auth/auth-mfa)

## Local boundary

The module uses the existing approved `SUPABASE_URL` environment name. The caller supplies the server-configured HTTPS project origin when it mounts the module. The verifier derives issuer and key source from that origin, requires a key ID and validates signature, issuer, audience, subject, session and time claims. It rejects anonymous tokens and future issuance, and validates `nbf` when present. It ignores key URLs and application role claims in tokens.

The JWKS fetch refuses redirects and has a three-second timeout. JOSE caches a successful key set in memory for up to ten minutes and observes a 30-second refresh cooldown for an unknown key. A matching key in a fresh cache can still verify a token during an outage. Requests requiring an unavailable or invalid key set fail closed. Managed key rotation and emergency invalidation timing require dev validation, including Supabase's own edge cache.

Every protected request resolves the exact issuer, subject and session through a trusted application port. The adapter must return the independent internal user ID and current application roles for an active bound session. Missing, expired or revoked session state denies access. An unavailable adapter returns a generic 503. Admin additionally requires the exact signed `aal2` value. HTTP errors follow the existing error envelope with generic messages and a request ID. Protected routes still need their own resource- and action-level authorization.

The Nest fixture exercises the verifier and guard using ephemeral ES256 and RS256 keys, a controlled JWKS response and synthetic current server state. Public health runs through the existing app separately. The module is available for future route integration.

## Verifier dependency

`jose` is pinned to **6.2.19**, the npm registry's latest release at review. It is MIT-licensed, ESM and has zero runtime dependencies. Its distributed README lists v6 as maintained and declares support for Node.js runtimes with Web Crypto and Fetch. The fixture exercises both permitted algorithms on the workspace's Node 24.23.0 pin. Using a maintained verifier supplies signature and claims checks and key rotation support without implementing JWT cryptography in this repository. [npm registry metadata](https://registry.npmjs.org/jose/6.2.19) · [jose runtime and support documentation](https://github.com/panva/jose/tree/v6.2.19#supported-runtimes)

The workspace audit reported zero high or critical advisories and no advisory for `jose`. The full report showed the two existing moderate `minimatch` advisories recorded in ADR-003. The lockfile passed pnpm's configured supply-chain checks. [ADR-003](ADR-003-foundation-stack-and-preview.md) · [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) · [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4)

## Remaining T03 work

Validate managed Google and verified email OTP, including PKCE redirects and native deep links. Validate the provider's TOTP challenge, renewal and downgrade behavior. Implement and test actual database-backed identity mappings, session and permission reads, revocation, account linking and recovery. Verify mobile SecureStore, logout and device behavior. Test cross-role and resource-level authorization against integrated routes. Full T03 remains open.
