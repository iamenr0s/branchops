# Architecture

Short decision records. Add an entry whenever a decision is made or changed.

## Starting decisions

### ADR-001: One data interface for live and demo
`PRDataSource` (in `src/lib/data-source`) defines every read and write the app needs. `GitHubDataSource` and `DemoDataSource` implement it; a factory picks one per request based on session and `DEMO_MODE`. UI and services never branch on mode, which keeps demo mode at full feature parity.

### ADR-002: All writes through a single mutation pipeline
Server actions in `src/server/actions` run: validate (zod) → authorise and isolate data → idempotency check → revalidate eligibility against current state → execute → audit log → typed result. Bulk operations reuse the same pipeline per PR.

### ADR-003: GitHub App for org access, user tokens for attribution
The GitHub App defines the permissions and the organisations BranchOps can reach; its user-to-server tokens are used for every live read, discovery and action, so each is attributed to the user (ADR-011). Installation tokens are not used: nothing runs as the app without a user. All tokens are server-only and encrypted at rest.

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

## Phase 2 decisions

### ADR-011: Live reads use each user's own user-to-server token (refines ADR-003)
Sign-in uses the GitHub App's OAuth credentials (Auth.js GitHub provider, database sessions). The resulting user access token (`ghu_`, 8 h, refreshable for 6 months) is the credential for every live read and for discovery, so GitHub itself enforces the intersection of the user's and the app's access — no app-level token can leak another user's repositories into a dashboard. No installation tokens are minted: background polling runs per user with that user's token, and webhooks call no GitHub API (they only invalidate cached data). Auth.js would store raw tokens on `Account`; the adapter is wrapped so they are dropped there and kept only encrypted on `GitHubAccount`. Refresh tokens are single-use, so refreshes are serialised per account and the new pair is written in one update.

### ADR-012: Multiple GitHub accounts per user
Signing in again while signed in (`prompt=select_account`) links another GitHub identity to the same user; each `GitHubAccount` keeps its own tokens, installations and discovered repositories (`GitHubAccountRepository`). A repository visible to several accounts is queried once, with the earliest-connected account. Organisation switching is a filter (`?org=`) exposed in the sidebar and on the Accounts page, so it composes with every view.

### ADR-013: Token encryption and key rotation
AES-256-GCM, format `v1.<keyId>.<iv>.<tag>.<ct>`, with the owner/purpose bound as AAD (`github-account:<userId>:<githubUserId>:access|refresh`) so ciphertexts cannot be swapped between rows or fields. `ENCRYPTION_KEYS` is an ordered key ring: the first key encrypts, all keys decrypt. **Rotation:** prepend a new key (`new:<key>,old:<key>`) and deploy; tokens are re-encrypted with the new key on their next write (every refresh, at most 8 h for expiring tokens); once no row uses the old id (`needsRotation()`), remove it. Losing all keys only forces users to reconnect GitHub.

### ADR-014: Sync: per-user server cache, webhooks invalidate, polling refreshes
`GitHubDataSource.listPullRequests` reads through a per-user in-memory cache (`src/server/cache.ts`, 60 s TTL, in-flight de-duplication; never shared between users). Batched GraphQL queries cover 8 repositories per request (open PRs paginated 50 at a time, plus the 30 most recently closed). Webhooks (`/api/webhooks/github`) verify `X-Hub-Signature-256` over the raw body, de-duplicate on `X-GitHub-Delivery` (`WebhookDelivery`, removed again if processing fails so a redelivery is not skipped), invalidate every cached user whose repository set contains the event's repository, and force rediscovery on `installation*` events. Because GitHub does not redeliver failed webhooks, an in-process poller (`src/instrumentation.ts` → `src/server/jobs/poll.ts`, `POLL_INTERVAL_SECONDS`) refreshes the caches of users active in the last 30 minutes. Manual refresh (`R`) calls `POST /api/sync` (same-origin only) to drop the user's cache before refetching.
*Revisit* when running more than one replica: the cache, poller and rate-limit snapshots are per process; move them to Postgres/Redis and a single job runner.

### ADR-015: Rate limits and retries
Every request goes through one Octokit `request` hook (`src/lib/github/client.ts`): rate-limit headers are recorded per credential owner (shown on the Accounts page), identical concurrent reads are de-duplicated, and the pure policy in `backoff.ts` retries network errors and 5xx with full-jitter exponential backoff, honours `retry-after` and `x-ratelimit-reset`, waits ≥ 60 s on unguided secondary limits, and gives up (typed `RATE_LIMITED` with the wait) rather than hold a request open longer than 20 s. GraphQL primary-limit errors arrive as HTTP 200 and are detected in the body. Errors become `GitHubError` with redacted detail; only the fixed `userMessage` reaches the browser.

### ADR-016: Repository settings are per user and enforced in the data source
Include/exclude, favourite, group and importance live in `RepoSettings`/`RepoGroup` keyed by user. `updateRepositorySettings` only touches repositories linked to one of the caller's accounts (data isolation in the data source, not the UI). Excluded repositories are still listed in settings but never queried. Settings writes go through server actions with zod validation and an audit entry; they skip the idempotency-key and live-revalidation steps of ADR-002 because they only write our own database and are set-to-value idempotent. In demo mode the same actions mutate the in-memory store and write simulated audit entries.

### ADR-017: Phase 2 security review outcomes
Fixed: the poller no longer extends a user's activity (only user reads do) and sign-out drops the user's cache, so background syncing stops within 30 minutes of the last visit and immediately on sign-out; the webhook body is read as a capped stream (chunked uploads cannot bypass the 5 MB limit) and HMAC-verified over raw bytes; `github_app_authorization` `revoked` deletes that GitHub user's stored tokens; `/api/sync` requires a matching `Origin`.
Accepted for now (single self-hosted instance, see ADR-014): repository names can stay listed up to 6 h after access is lost (PR contents are still protected because reads use the user's own token; installation events force rediscovery sooner); the refresh-token lock is per process; the demo store is shared by all demo visitors. No "disconnect account" action yet; revoking the app on GitHub removes the tokens. Production must set `AUTH_URL` (Auth.js `trustHost` is on for self-hosting behind a proxy).

## Phase 3 decisions

### ADR-018: One action union, one eligibility function, one pipeline
Every PR write is a `PullRequestAction` (discriminated union, zod schema in `src/lib/validation/pr-actions.ts`) executed by `PRDataSource.executeAction`. `checkAction()` (`src/lib/pr/eligibility.ts`, pure) decides whether the viewer may do it and why not; the panel uses it to disable controls with an explanation (`aria-disabled` + description, so the reason stays reachable by keyboard), the server pipeline (`runPullRequestAction`) re-runs it against a **fresh, uncached** detail fetch immediately before executing, and demo mode runs it again inside the simulation. Pipeline order: zod → session → idempotency key (client-generated UUID per user intent; Postgres `IdempotencyKey` in live mode, in-memory in demo; released on failure so the intent can be retried) → fresh detail + eligibility → execute → audit (action, target, result, non-content metadata; never bodies) → typed `ActionResult`. Bulk operations (Phase 4) call the same pipeline per PR.
Live branch-protection details (required approvals, conversation resolution, strict status checks) would need the broad Administration read permission, so they are not read: GitHub's `mergeStateStatus`/`reviewDecision`, per-check `isRequired`, `viewerCanUpdateBranch` and `isMergeQueueEnabled` carry their effect, and GitHub enforces the rules on the write itself.

### ADR-019: Merge uses `PUT /pulls/{n}/merge` pinned to the revalidated head; merge-queue branches are not merged directly
The sync merge endpoint with `sha` = the head SHA we revalidated makes GitHub refuse (409) if anything was pushed in between; reviews pin `commit_id` the same way and update-branch sends `expected_head_sha`. No admin/bypass parameter is ever sent (a test asserts the exact request body). When `isMergeQueueEnabled` is true, direct merge is disabled with an explanation ("add it to the queue on GitHub") rather than calling the newer `merge-async`/queue APIs, which could not be independently confirmed. Labels can only be added from the repository's existing label list (GitHub does not document whether unknown names are created), and assignees GitHub silently ignores are reported back.

### ADR-020: Untrusted content rendering
PR bodies and comments render through react-markdown + remark-gfm + rehype-sanitize (GitHub's allowlist) with images removed (no third-party fetches from untrusted content) and links opened with `noopener noreferrer nofollow`. Diffs are highlighted with lowlight into a hast tree rendered as React elements (no HTML strings, no `dangerouslySetInnerHTML`). Files load lazily (Files tab, code-split highlighter), capped at 300 files, patches over 100 KB are dropped and render 400 lines at a time.

### ADR-021: Process-wide state lives on `globalThis`
Next.js bundles route handlers, server actions and pages separately, so a module-level `Map` exists once **per bundle**. This broke demo detail state (an action mutated one copy, the detail route read another) and would have split the refresh-token lock (two bundles refreshing the same single-use token at once). All process-wide state — demo store and details, PR cache, refresh locks, rate-limit snapshots, in-flight de-dup, demo idempotency and audit — is held on `globalThis` under `__prcc*` keys.

## Phase 4 decisions

### ADR-022: Per-user settings live in services, not in `PRDataSource`
Saved views, scoring rules, notification preferences, notifications and Slack/Teams targets are our own data, not GitHub data. They are handled by `src/server/services/user-settings.ts` and `notifications.ts`, which branch on the request context exactly like the audit log and idempotency keys: Postgres (scoped by `userId` in every query, `updateMany/deleteMany … where { id, userId }` so another user's id matches nothing) in live mode, process memory on `globalThis` in demo mode. `PRDataSource` stays the single interface for PR data. Saved views and scoring rules ride along in `PullsPayload`, so the sidebar, command palette and table get them without extra requests. Settings writes go through `settingsAction` (zod → session → write → audit → typed result); like ADR-016 they skip idempotency keys and GitHub revalidation because they are set-to-value writes to our own store.

### ADR-023: Bulk operations reuse the single-PR pipeline
The pipeline body moved to `src/server/services/pr-pipeline.ts` (`executePrAction`); `runPullRequestAction` and `runBulkAction` both call it. A bulk run is: `previewBulkAction` (read-only, fresh detail + `checkAction` per PR, 4 at a time) → confirmation modal listing eligible PRs and the blockers of skipped ones → `runBulkAction` with **one idempotency key per PR** (generated per intent in the browser, reused on retry) → sequential execution, each PR revalidated against fresh state immediately before its own write → per-PR results; skipped PRs are never sent. Bulk is limited to 50 PRs and to six actions (merge, approve, request reviewers, add labels, close, update branch); approvals in bulk carry no review body. Audit entries are per PR with `bulk: true`.

### ADR-024: Prioritisation is pure and client-side
`src/lib/scoring/score.ts` computes one category per PR (first match: draft → needs your attention → conflicts → failing → changes requested → ready → stale → waiting) and a transparent score: the sum of configured factor points × repository-importance multiplier `1 + (importance − 1) × importanceWeight`. The browser computes it from the payload (same as filters, ADR-006), so the Priority column's tooltip shows exactly the parts that were summed. Rules are per user (`ScoringConfig.rules`, merged over defaults so new factors get a value); `staleDays` in the rules also drives the stale view, summary card and notifications.

### ADR-025: Notifications are derived from state transitions
Each read of the working set (dashboard payload, polling job) compares the user's PRs with the previous observation and emits events for false → true transitions (`src/lib/notifications/derive.ts`, pure): review requested (to the requested reviewer), approved / checks failed / ready to merge / merge conflict / stale (to the author), new comment (comment count grew, to the author and reviewers). Routing follows the user's preferences per event and channel. In-app rows are de-duplicated by `(userId, dedupeKey)` with `dedupeKey = event:pr:updatedAt`, so two replicas or concurrent reads store an event once. Slack/Teams deliveries run after the in-app write without blocking the response and are audited (`notification.slack|teams`), including failures. Demo mode simulates deliveries (audit entries marked Simulated) and seeds the centre from the current state on its first observation. Each Slack/Teams send first claims `notify:<channel>:<dedupeKey>` in the idempotency store, so concurrent reads, the poller and replicas send an event once even when in-app is off; each observation sends at most 10 messages per target plus one "N more" digest and stops on HTTP 429.
*Limits:* the baseline snapshot is per process; after a restart, live mode stays silent until the next change (no baseline), so transitions during downtime are missed. Comments by the viewer can notify the viewer. *Revisit* with a persisted snapshot or webhook-driven events when running several replicas.

### ADR-026: Webhook URLs are secrets
Slack/Teams URLs are validated against a fixed host allowlist (https, port 443, no credentials), stored encrypted with AAD `webhook-target:<userId>:<kind>`, never returned to the browser (only the host is shown), never written to audit metadata, and re-checked against the allowlist before every POST, which refuses redirects and times out after 5 s.

### ADR-027: Phase 4 security review outcomes
Fixed: duplicate Slack/Teams sends (deliveries now claim a dedupe key, see ADR-025); unbounded webhook fan-out (cap + digest + stop on 429); one bulk preview or run per user at a time (per-process lock, each can fan out to ~100 GitHub requests); delivery errors no longer misreport audit failures as an unreadable URL.
Accepted: demo-mode saved views, scoring rules, notification preferences and webhook hosts are shared by every demo visitor, like the demo store (ADR-008); names render as React text and demo webhooks never send. Use per-visitor demo state before exposing demo mode publicly. The Teams allowlist includes multi-tenant Azure hosts (`*.logic.azure.com`, `*.api.powerplatform.com`): a user can only send their own notifications to a flow they control, which is not SSRF into our network. Notification titles of repositories a user later loses access to remain visible to that same user only.

## Phase 5 decisions

### ADR-028: Analytics are pure and computed client-side from the pulls payload
Metrics (`src/lib/analytics/metrics.ts`) are pure functions over the same `PullsPayload` the dashboard uses (ADR-006, ADR-024), so analytics work identically in demo and live mode, add no API surface and no GitHub requests. Definitions live in one place (`src/lib/analytics/definitions.ts`), shown under each metric and mirrored in docs/ANALYTICS.md. Trade-off: live history is the payload's window (open PRs + 30 most recent closures per repo); the UI states this. A persisted metrics history would need a background sync table and is deferred until someone needs year-long trends. Bucketing uses fixed 24 h / 7 d steps from the range start, so the library is time-zone free; the UI picks local-midnight starts.

### ADR-029: Security headers and a static CSP
`next.config.ts` sends CSP, `X-Frame-Options: DENY`, `nosniff`, referrer and permissions policies, COOP and (production) HSTS on every route. Scripts allow `'unsafe-inline'` because Next's bootstrap and next-themes inject inline scripts; a nonce CSP would need a proxy and per-request nonces threaded through every page for little gain, since all untrusted content is rendered as sanitised React elements (ADR-020) and no raw HTML is injected. `img-src` allows only GitHub avatars (the Markdown renderer already drops images from untrusted content); HSTS omits `includeSubDomains` so a self-hosted instance cannot force HTTPS onto sibling subdomains; `form-action` allows github.com for the OAuth redirect. No `upgrade-insecure-requests`: self-hosted instances may run on plain HTTP inside a private network; for the same reason the demo cookie's `Secure` flag follows the scheme of the request's `Origin`. Phase 5 security review: no confirmed issues. Applied its suggestions above plus `AUTH_URL` in `.env.example`. Dependency updates (Actions, base images, npm) come from Renovate (`renovate.json`). Deferred: a nonce CSP. Actions are pinned to commit hashes by Renovate (`helpers:pinGitHubActionDigests`) the Node base image by digest, declared once in the Dockerfile's `node-base` stage, and the PostgreSQL image by digest in docker-compose.yml and the CI services (Renovate moves the digests); CI adds semgrep, gitleaks, `pnpm audit` and Trivy, and releases are cosign-signed (SECURITY.md).

### ADR-030: Container layout and seeding
One multi-stage Dockerfile with two final targets: `runner` (Next standalone output, non-root `node`, healthcheck) and `migrate` (build stage with the Prisma CLI, runs `prisma migrate deploy` then the seed). Compose runs `migrate` to completion before `app`, so upgrades migrate automatically and the runtime image carries no CLI or dev dependencies. Every table holds per-user data created on sign-in and demo data is in memory (ADR-008), so `prisma/seed.ts` inserts nothing: it checks that migrations are applied and removes expired idempotency keys and webhook deliveries older than 30 days (GitHub redelivers for at most 3).

### ADR-031: One local admin login gates the instance
Before, demo mode had no login at all and live mode let any GitHub user sign in. Now one local admin account
(`AdminUser`, at most one row: unique `singleton` column plus a check constraint) gates everything, in both modes and
before any GitHub sign-in, like lanwarden. Enforcement is in `getRequestContext`, which returns `anonymous` without a
valid admin session; every page, API route and action already refuses that context. `src/proxy.ts` adds an optimistic
cookie-presence redirect/401 (so page code does not run and client navigations are covered), and the Auth.js route
(including the OAuth callback) refuses requests without the admin session. Open: `/sign-in`, `/api/health`,
`/api/webhooks/github`.
Passwords are scrypt (N=2^15, r=8, p=1, parameters stored in the hash); an unknown username runs scrypt against a dummy
hash. Sessions are 32 random bytes in an httpOnly, SameSite=Lax cookie (Lax so the GitHub OAuth callback carries it),
stored only as SHA-256, 7 days. Failed logins are throttled per address (5 per 15 min) and per username (20), lockouts
double from 30 s to 15 min and live in `LoginThrottle` so restarts don't reset them. The address is the last
`X-Forwarded-For` entry (Next sets it to the socket address); a client that reaches the app directly can forge it,
which only weakens the per-address limit. First-run setup is open to whoever arrives first unless `ADMIN_SETUP_TOKEN`
is set. Setup, login and logout are authentication, not PR mutations: they are zod-validated and audited (`AuditLog`
with no `userId`, actor `admin:<name>` or `anonymous`; typed usernames are never logged) but skip the idempotency and
eligibility steps. Consequence: demo-only deployments now need the database too (Compose already provides it).
Accepted: anyone can lock the admin out for up to 15 minutes at a time by failing the username limit; recovery from a
forgotten password is deleting the `AdminUser` row (docs/INSTALL.md).
Account management (Settings → Admin account), as in lanwarden: password change and optional TOTP two-step
verification (RFC 6238, SHA-1, 6 digits, 30 s, one step of drift; implemented on `node:crypto`, tested against the RFC
vectors). The TOTP secret is encrypted with `ENCRYPTION_KEYS` (so MFA needs it, also in demo-only mode) and bound to
the admin id; 10 recovery codes of 80 random bits are stored as scrypt (N=2^14) salted with the admin id, deterministic so a code is still found by exact match (earlier releases used SHA-256; those codes no longer match). Each TOTP step and each recovery code works
once, enforced by conditional updates (`totpLastStep < step`, `array_remove` where present) so concurrent requests
cannot reuse a code. With MFA on, the password step opens a 5-minute `mfaPending` session that grants nothing; the code
step replaces it with a real session, and failures stay throttled. Every change needs the current password (plus a
code when MFA is on), is throttled and audited, and deletes every other session. Not adopted from lanwarden: a
setting that forces MFA, and a CLI reset (docs/INSTALL.md has the SQL instead). Enrolment shows the secret and an
`otpauth://` link, not a QR code.

## Open questions

- Compose was verified on the dev machine with podman-compose 1.6 (db healthy → migrate applied + seeded → app healthy). podman-compose ignores `service_completed_successfully` ([docs/INSTALL.md](INSTALL.md) documents running `migrate` first) and Podman's OCI images drop Dockerfile `HEALTHCHECK`, so the compose file declares the healthcheck too. Docker Compose ordering is not yet exercised end-to-end; CI only runs `docker compose config`.

### ADR-032: Component tests in jsdom, live-mode services against an in-memory Prisma
Vitest runs two projects: `node` (`tests/unit`, `tests/integration`) and `dom` (`tests/components/**/*.test.tsx`,
jsdom plus Testing Library, with stubs in `tests/components/setup.ts` for the browser APIs Radix needs). Live-mode
(GitHub) service code is tested against `tests/fixtures/memory-prisma.ts`, a small in-memory Prisma stand-in that
enforces unique constraints and refuses query shapes it does not model (relations via `include`), instead of a real
Postgres, so `pnpm test` stays database-free. Raw SQL and real constraint behaviour are covered by the e2e suite.
Coverage counts every file under `src/` except the generated `src/components/ui`.
