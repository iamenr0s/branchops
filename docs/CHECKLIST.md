# Implementation checklist

Tick an item only when it works end-to-end, including in demo mode. Spec references point to docs/SPEC.md sections.

## Phase 1 — Architecture, design system, working demo dashboard

- [x] Scaffold Next.js (App Router, TS strict, Tailwind, ESLint) with pnpm; scripts: dev, lint, typecheck, test, test:e2e, build, db:migrate, db:seed
- [x] shadcn/ui initialised; design tokens for status colours (success/failure/pending/draft); dark + light mode
- [x] docs/ARCHITECTURE.md: data flow, `PRDataSource` interface, demo vs live switch, caching strategy
- [x] Prisma schema v1 (users, accounts, GitHub installations, repositories, repo settings, saved views, scoring config, notification prefs, notifications, audit log, idempotency keys, webhook deliveries) + first migration
- [x] `PRDataSource` interface and factory; `DemoDataSource` implementation
- [x] Deterministic demo generator: ≥2 orgs, ≥5 repos, ≥10 developers, ≥50 PRs, mixed review/CI states, conflicts, Dependabot/Renovate, stale, drafts, merged this week (§13)
- [x] App shell: collapsible sidebar, header with global search, theme toggle, demo-mode banner
- [x] Summary cards (all 10 in §2); clicking a card filters the table
- [x] PR table with all columns (§3): sorting, pagination, column visibility, grouping, multi-select, density toggle
- [x] Instant search + advanced filters (§4)
- [x] Predefined views (§4)
- [x] Loading skeletons, empty states, error states, toasts
- [x] Command palette (Cmd/Ctrl+K) + keyboard shortcuts help
- [x] Unit tests for filters, generator invariants
- [x] `/verify` green

## Phase 2 — GitHub auth, repository discovery, live sync

- [x] Auth.js with GitHub provider; session stored in DB; demo mode available without sign-in
- [x] GitHub App support: installation discovery, user-to-server tokens (server-only) for every read and user-attributed action
- [x] Token encryption at rest (AES-256-GCM) with key rotation notes
- [x] Multiple GitHub accounts per user; organisation switching
- [x] Automatic repository discovery; include/exclude; favourites; repository groups (§7)
- [x] `GitHubDataSource`: batched GraphQL PR queries with pagination
- [x] Rate-limit tracking, exponential backoff with jitter, request de-duplication
- [x] Webhook endpoint with `X-Hub-Signature-256` verification and delivery de-duplication
- [x] Polling fallback with configurable interval
- [x] TanStack Query caching; automatic + manual refresh
- [x] Integration tests with mocked GitHub
- [x] `/verify` green + security-reviewer pass

## Phase 3 — PR details, code review, individual actions

- [x] Resizable side panel, URL-addressable (deep link) without leaving the dashboard
- [x] Sanitised Markdown description; review history; comments and threads
- [x] Changed files + syntax-highlighted diffs (lazy-loaded, size-limited)
- [x] Commits; CI checks with log links; requested reviewers; merge requirements; activity timeline
- [x] API capability verified for every action below (docs/GITHUB_API_LIMITATIONS.md)
- [x] Actions via mutation pipeline: approve, request changes, comment, request reviewers, assign, labels add/remove, convert to draft, ready for review, update branch, merge / squash / rebase, close / reopen
- [x] Actions disabled with an explanation when not permitted (permissions, protection rules, required checks, own PR)
- [x] Simulated equivalents in demo mode, labelled "Simulated"
- [x] Audit log entries for every write
- [x] Tests for eligibility logic and actions
- [x] `/verify` green + security-reviewer pass

## Phase 4 — Bulk operations, saved views, notifications, prioritisation

- [x] Bulk: merge eligible, approve eligible, assign reviewers, apply labels, close, update branches
- [x] Confirmation modal listing affected PRs, eligibility and blockers
- [x] Eligibility revalidated immediately before each execution; per-PR success/failure results
- [x] Custom views: create, rename, save, delete (persisted)
- [x] Smart categories (§8) + transparent priority score with breakdown tooltip
- [x] Configurable scoring rules and repository importance
- [x] In-app notification centre for all events in §10
- [x] Notification preferences; Slack and Microsoft Teams webhooks (with simulated delivery in demo mode)
- [x] Tests for scoring, bulk eligibility, notification routing
- [x] `/verify` green + security-reviewer + ui-reviewer pass

## Phase 5 — Analytics, testing, hardening, deployment

- [x] Analytics page: all metrics in §9, date range + repository filters, metric definitions shown in UI and docs
- [x] Analytics unit tests against fixed fixtures
- [x] Security hardening review (CSRF, input validation, data isolation, log redaction, headers/CSP)
- [x] Admin login gating every page, API and action in demo and live mode (first-run setup, lockout, audit) — ADR-031
- [x] Admin account settings: password change, TOTP two-step verification with recovery codes, log out — ADR-031
- [x] Playwright e2e suite against demo mode
- [x] Dockerfile (multi-stage, non-root), docker-compose (app + Postgres), healthcheck
- [x] `.env.example`, migrations, seed script
- [x] GitHub App setup guide (permissions, events, callback URLs)
- [x] README (demo mode) with docs/INSTALL.md (configuration, production deployment) and docs/DEVELOPMENT.md (local dev)
- [x] GitHub Actions CI: lint, typecheck, test, build, e2e
- [x] Final `/verify` green

## Post-release — test coverage

- [x] Coverage pass (#96–#101): 99.29% lines, 97.34% branches, 99.1% statements, 98.35% functions (`pnpm exec vitest run --coverage`)
- [x] Bug found by the pass fixed: a stored password hash whose scrypt cost exceeds the 128 MiB cap is rejected instead of throwing (#100); so is one that breaks OpenSSL's N < 2^(16·r) rule (r = 1 with log N ≥ 16), which #100 missed
- [x] Dead code removed: the unreachable analytics activity empty state (#97) and the unused `resetFilters` (#100)
- [x] Remaining uncovered code is unreachable by tests on purpose: guards behind disabled submit buttons, SSR/framework glue (app pages, providers, instrumentation), demo-generator branches the fixed seed never takes, and defensive `??` fallbacks
