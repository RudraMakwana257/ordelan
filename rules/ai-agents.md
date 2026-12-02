# Ai Agents rules
Canonical specification: [docs/admin-ai.md](../docs/admin-ai.md).

## Mandatory
Gemini primary, Groq eligible fallback only; free-only by default, data policy before inference, tools scoped/re-authorized, schema validation and approval. No raw KYC or unrestricted SQL, no AI in money/dispatch path.

## Acceptance evidence
Prompt injection, quota failure, denied action, stale approval, kill switch tests.

If a requirement conflicts with the approved plan or security invariants, stop and ask Michael; founder approves contract/scope changes.

## Implementation enforcement
Read `docs/ai/agent-operations.md`. Per-role schemas, scoped server actor, data/budget gates, no fallback for refusal, privacy or denial. Kill switch checked before effects. Evaluate fixed synthetic set and approve model/prompt version. No raw sensitive data or extra runtime provider.
