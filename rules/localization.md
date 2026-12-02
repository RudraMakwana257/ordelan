# Localization rules
Canonical specification: [docs/security-quality.md](../docs/security-quality.md).

## Mandatory
Stable translation keys with ICU, locale registry, reviewed five locales, safe fallback, no dynamic AI on UI rendering. Human review safety/legal/payment content.

## Acceptance evidence
Missing keys, plurals, mixed script, expansion and offline critical strings.

If a requirement conflicts with the approved plan or security invariants, stop and ask Michael; founder approves contract/scope changes.

## Implementation enforcement
Read `docs/localization/language-lifecycle.md`. Stable feature keys, CI ICU and placeholder checks, reviewed critical content, dynamic version/fallback and retirement. No raw key or AI inference during render. Preserve Romanized locale preference.
