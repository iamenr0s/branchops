# Architecture

Short decision records. Add an entry whenever a decision is made or changed.

## Starting decisions

### ADR-001: One data interface for live and demo
`PRDataSource` (in `src/lib/data-source`) defines every read and write the app needs. `GitHubDataSource` and `DemoDataSource` implement it; a factory picks one per request based on session and `DEMO_MODE`. UI and services never branch on mode, which keeps demo mode at full feature parity.

### ADR-002: All writes through a single mutation pipeline
Server actions in `src/server/actions` run: validate (zod) → authorise and isolate data → idempotency check → revalidate eligibility against current state → execute → audit log → typed result. Bulk operations reuse the same pipeline per PR.

### ADR-003: GitHub App for org access, user tokens for attribution
Installation tokens are used for reads and discovery across organisations. User-to-server tokens are used for actions that must be attributed to the user (reviews, comments, merges). All tokens are server-only and encrypted at rest.

### ADR-004: Webhooks first, polling fallback
Webhooks update the cache and notifications; a configurable polling job covers installations without webhook delivery.

## Phase 1 decisions

### ADR-005: Data flow for the dashboard
`GET /api/pulls` returns one `PullsPayload` (viewer, orgs, repos, open PRs plus PRs closed/merged within the history window). The dashboard layout prefetches it on the server via `getPullsPayload()` and hydrates TanStack Query (`HydrationBoundary`), so the first paint has data; the client refetches every 60 s, on window focus and on manual refresh (`R`). Query keys live in `src/lib/query-keys.ts`.

### ADR-006: Filtering is pure and client-side; filter state lives in the URL
All filters, predefined views and summary cards are pure functions in `src/lib/filters` (unit-tested) applied in the browser to the loaded working set, which makes search instant. Filter state is validated by one zod schema (`src/lib/validation/filters.ts`) that saved views will reuse, and is serialised to the URL (repeated params for lists) so every view is shareable. Summary cards and predefined views are the same `ViewId` predicates, so a card's count always equals the rows it filters to.
*Revisit* if a live account's working set grows past a few thousand PRs: move `applyFilters` server-side behind the same schema.

### ADR-007: Merge readiness is derived from GitHub's `mergeStateStatus`
Live mode trusts GitHub's `mergeStateStatus`; demo mode simulates it with `simulateMergeStateStatus()` from the same branch-protection inputs (`src/lib/pr/status.ts`). `computeBlockers()` explains *why* a PR is blocked and will back Phase 3 eligibility checks, so UI disabling, server revalidation and demo simulation share one implementation.

### ADR-008: Demo data is deterministic and held in one in-memory store
`generateDemoData(now, seed)` uses a seeded mulberry32 PRNG with dates relative to `now`; fixed "scenario" overrides guarantee every required state exists (ready, conflicts, failing/pending CI, drafts, changes requested, stale, review requested from the viewer, Dependabot/Renovate, merged this week). The store is one per server process (`globalThis`), shared by visitors and reset on restart — acceptable for a demo; simulated mutations in Phase 3 mutate it.

### ADR-009: Dependency versions
Current stable versions, with three deliberate exceptions:
- **TypeScript 6.x**, not 7.0: typescript-eslint (used by `eslint-config-next`) does not support TS 7.0 yet. Upgrade when it supports TS ≥ 7.1.
- **Prisma 7.10.x**: the `prisma` package's `latest` tag pointed at an 8.0 release candidate with a different CLI; CLI and client are pinned to the same stable 7.x. Prisma 7 uses `prisma.config.ts`, the `prisma-client` generator (output `src/generated/prisma`, git-ignored, generated on `postinstall`) and the `@prisma/adapter-pg` driver adapter.
- **TanStack Table v9** (current stable) with an explicit feature registry (`src/components/pr-table/table-features.ts`). State slices passed to `useTable` must be referentially stable; `autoResetExpanded` is off because expansion is reset explicitly when grouping changes.

shadcn/ui components are generated with the CLI and import `cn` from shadcn's `cn` package (replaces clsx + tailwind-merge). Fonts are the system stack, so builds need no network access.

### ADR-010: UI preferences are per-browser
Density, column visibility, grouping, page size and sidebar state are stored in `localStorage` (`src/lib/preferences.ts`); they are conveniences, not data. Saved views (Phase 4) are persisted in Postgres.

## Open questions

- No compose provider (docker-compose/podman-compose) is installed on the dev machine; Postgres runs via `podman run` locally. Compose itself is exercised in Phase 5.
