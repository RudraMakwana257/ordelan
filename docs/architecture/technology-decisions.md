# Stack decision record — proposed validation baseline
No exact package versions or provider prices asserted. Phase 0 selects compatible supported versions and writes lockfile + ADR; do not install every optional tool at once.

| Decision | Selected / candidate | Why for solo founder | Alternative and trigger |
|---|---|---|---|
| Language/runtime | TypeScript strict, supported Node LTS | One main language, contracts shared | Go/Java/Python only if workload/team warrants separate service |
| Mobile | React Native + Expo, Expo Router | Two apps sharing UI primitives/SDK, native integration escape hatch | Flutter or native only if measured native limitations justify migration |
| Web | Next.js, Tailwind, accessible headless components | Public SEO and separate admin app | Static hosting where sufficient; no forced SSR for admin |
| API | NestJS + Fastify, Zod, OpenAPI | Structured modules, server validation, typed clients | Simpler Fastify if Nest overhead blocks actual need; validate plugins |
| Database | Managed PostgreSQL/PostGIS, Drizzle and SQL | Transactions, spatial queries and transparent constraints | Prisma viable; document-first DB not primary finance/scheduling store |
| Auth | Supabase Auth, Google/email OTP, TOTP admin | Managed sessions, lower custom security burden | SMS via approved Indian provider feature flag; no custom OTP service |
| Storage | Private Supabase Storage via adapter | Managed access; short-lived URLs | S3-compatible storage when cost or residency warrants |
| Queue | pg-boss | Reuse PostgreSQL, durable work | Redis/BullMQ only when measured queue contention or isolation need |
| State | TanStack Query, React Hook Form; Zustand only for real local state | Avoid duplicated server truth | Native state simple first |
| Mobile storage | Expo SecureStore or verified equivalent for session secrets | Avoid plain async storage | Platform keychain adapters where necessary |
| Live updates | Poll authoritative booking/inbox while active + push invalidation | Simple recovery and no persistent socket requirement | WebSocket/SSE after latency/traffic evidence |
| Localization | i18next + ICU + Intl | Stable locale keys and extensibility | Offline IndicTrans2/IndicXlit draft tooling only after license/quality review |
| AI | Gemini primary, Groq fallback; thin gateway | Minimal runtime providers, replaceable models | Google ADK only with justified orchestration need; no extra provider |
| Payment | Razorpay/Route candidate | Marketplace integration candidate | Alternate approved provider if onboarding/terms unsuitable |
| Email/maps/SMS | Evaluate actual commercial terms, security, availability | No premature paid integrations | Manual pin, email fallback; no SMS until compliance and abuse limits |
| Monorepo | pnpm + Turborepo | Shared contracts and isolated app builds | Keep packages only when consumed |
| Logging/telemetry | Pino structured logs; OpenTelemetry instrumentation; Sentry candidate | Actionable errors; avoid raw PII | Simple managed logs first, hosted tracing only as needed |
| Testing/security | Vitest, fast-check, Testcontainers, Playwright, Maestro, k6; Gitleaks, Trivy, Semgrep or approved equivalents | Verify invariants, supply-chain and device behavior | Add only applicable checks; no fake green jobs |
| CI/hosting | GitHub Actions, Docker; managed DB + API/worker host, separate web deploys | Lean operation | IaC/OpenTofu if provisioning complexity justifies |

Phase 0 spike: boot all workspace targets; verify Node/package/Expo SDK peer compatibility; OAuth redirect and token verification; PostGIS and btree_gist in dev DB; Drizzle migration and raw SQL constraint; pg-boss startup/recovery; Fastify validation/OpenAPI generation; native build and secure storage; dependency licenses and CVE scan; actual provider quotes and free-tier restrictions. Document support horizon, version pin, cost, data retention, exit strategy and owner for each external dependency. No production account or spend without founder approval. Commercial hosting, app stores, backups, SMS/DLT and AI terms are gates, not guaranteed free services.

## Revised foundation spike
Explicitly test direct/session/transaction connection behavior for the chosen API driver, pg-boss version and migration runner against the managed provider; document selected URLs by purpose without secrets, connection budget and restart behavior. Validate recovery capability against business-loss limits before accepting a hosting plan. No AI SDK, advanced editor or optional observability service is a prerequisite for the first complete journey.
