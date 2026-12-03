# ADR-003 — Local foundation stack and preview evidence

GBM-T01 covers the local slice of Gate B, Phase 0 and T01. The six independent apps exercise the initial runtime and surface boundaries. HQ coordinates implementation and review. The applications run independently of HQ.

| Concern                | Decision                                                                                                               |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Runtime and workspace  | Exact Node 24.23.0, pnpm 12.26.0, Turbo 2.11.13 and TypeScript 6.0.3 pins, strict TypeScript and a frozen lockfile     |
| Server                 | NestJS 12.6.3 with Fastify adapter for API, Nest application context for worker, node-postgres for the readiness probe |
| Web                    | Two Next.js 16.5.0 apps, with public information and an access-required admin page                                     |
| Mobile                 | Separate Expo 58.1.1 projects with separate local identifiers, Metro ports and Android exports                         |
| Database               | PostgreSQL 17 / PostGIS 3.6 Docker image pinned by digest, with btree_gist provisioned for the isolated local database |
| Continuous integration | GitHub Actions runs lint, typecheck, format, tests, build, PostgreSQL integration and an npm advisory check            |

TypeScript, ESLint and Prettier catch type, source and format issues. Node's built-in test runner and Fastify inject exercise the two health routes. The probe role has database login and connectivity for a constant read query. Provider access and application runtime and migration roles belong to the later database work.

The local checks map to DEV-01 and DEV-02 for scoped review and executable quality gates, ARC-03 for stack compatibility, REL-01 for CI and service lifecycle evidence, QA-01 for route and database tests, and PROD-02 for separate public, admin, customer and partner surfaces.

The CLAUDE.md early Phase 0 exception applies to hosted previews. The initial GitHub CI workflow provisions only an ephemeral database. Hosted builds, managed connection modes and recovery, OpenAPI and business schema (T02), authentication and secure storage (T03), and dependency/device release gates in T21 remain pending. The product owner controls provider selection, cost and deployment.

## Dependency review

The pinned pnpm enforces a strict 1,440-minute release age. Lockfile verification passed with zero age exemptions and no deprecated packages. The Expo SDK dependency map confirms React 19.3.0 and React Native 0.88.1. The Fastify adapter loaded Fastify 5.12.8.

The installed-workspace inventory from `pnpm -r licenses list --json` includes MIT, Apache-2.0, BSD, ISC, Blue Oak and related permissive terms. It also identifies LGPL-3.0-or-later libvips from Next.js/Sharp, MPL-2.0 Lightning CSS, CC-BY-4.0 Can I Use data, and a BSD-3-Clause option for node-forge. Record notices and review distribution obligations before releasing installable builds or redistributing native binaries.

`pnpm audit --audit-level high` passed with zero high or critical advisories. The all-severity report returned two moderate advisories for minimatch 10.2.6 in TypeScript lint parsing and Expo fingerprinting. The patched releases use minimatch 11. The workspace retains the upstream dependency ranges for these local tool paths pending compatible updates. Recheck before T21.

- [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249)
- [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4)
