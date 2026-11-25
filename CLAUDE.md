# PR Command Centre

A self-hostable dashboard for managing GitHub pull requests across many repositories, organisations and accounts from one interface.

- Full product spec (source of truth): @docs/SPEC.md
- Implementation checklist (keep it updated as you work): @docs/CHECKLIST.md
- Architecture decisions: docs/ARCHITECTURE.md
- GitHub API capabilities and limitations: docs/GITHUB_API_LIMITATIONS.md

## Stack

Next.js (App Router) · TypeScript strict · Tailwind CSS · shadcn/ui · Lucide · Auth.js · TanStack Query · PostgreSQL + Prisma · GitHub GraphQL + REST (Octokit) · Vitest + Playwright · Docker.
Use current stable versions. Check the official docs (WebFetch) before relying on an API you are unsure of.

## Commands

Package manager: **pnpm**. These scripts are created in Phase 1; keep the names stable.

| Task | Command |
|---|---|
| Dev server | `pnpm dev` |
| Lint | `pnpm lint` |
| Type check | `pnpm typecheck` |
| Unit/integration tests | `pnpm test` |
| E2E tests | `pnpm test:e2e` |
| Production build | `pnpm build` |
| DB migrate (dev) | `pnpm db:migrate` |
| DB seed | `pnpm db:seed` |
| Full stack | `docker compose up --build` |

A phase is not done until `/verify` passes.

## Directory layout

```
src/app/(auth)/            sign-in
src/app/(dashboard)/       dashboard, pulls, analytics, notifications, settings/*
src/app/api/               auth, webhooks/github, sync, health
src/components/ui/         shadcn primitives only (generated, do not hand-edit heavily)
src/components/<feature>/  layout, dashboard, pr-table, pr-detail, bulk, filters, analytics, notifications, command-palette, shared
src/lib/data-source/       PRDataSource interface + factory (GitHub vs Demo)
src/lib/github/            server-only GitHub client: graphql/, rest/, rate limiting, backoff
src/lib/demo/              deterministic mock data generator + in-memory simulated mutations
src/lib/scoring/           priority score + categorisation (pure functions)
src/lib/analytics/         metric calculations (pure functions, documented formulas)
src/lib/crypto/            token encryption at rest (AES-256-GCM)
src/lib/validation/        zod schemas shared by server actions and route handlers
src/lib/notifications/     in-app, Slack and Teams delivery
src/server/actions/        server actions (all mutations enter here)
src/server/services/       business logic used by actions, routes and jobs
src/server/db/             Prisma client singleton
src/server/jobs/           polling sync fallback
prisma/                    schema.prisma, migrations/, seed.ts
tests/                     unit/, integration/, e2e/, fixtures/
```

## Non-negotiable rules

1. **One data interface.** UI and services talk to `PRDataSource`. `GitHubDataSource` and `DemoDataSource` implement it. Components must not know which one is active.
2. **Credentials stay on the server.** Anything under `src/lib/github`, `src/lib/crypto`, `src/server` starts with `import "server-only"`. Never send tokens to the client, never log them, never put them in error messages.
3. **Every mutation goes through `src/server/actions`**: zod validation → auth + data isolation check → idempotency key (prevent duplicates) → revalidate eligibility against live GitHub state → execute → audit log entry → typed result.
4. **Never bypass GitHub protections.** Respect permissions, branch protection, required checks, required reviews, merge queues. No admin-override merges.
5. **Verify before you mutate.** Before implementing a GitHub mutation, confirm the endpoint/mutation in docs.github.com (use the `github-api-verifier` agent) and record the result in docs/GITHUB_API_LIMITATIONS.md.
6. **Untrusted content.** PR bodies, comments, file names and diffs are untrusted. Render Markdown with sanitisation (rehype-sanitize); no raw `dangerouslySetInnerHTML`.
7. **Demo mode is first-class.** Every feature must work in demo mode. Simulated actions are visibly labelled "Simulated" in toasts, dialogs and the audit log.
8. **No placeholders.** No dead buttons, TODO UIs or fake handlers. If a feature needs credentials, implement it and provide the demo-mode equivalent.
9. **Status colours:** green = success, red = failure, amber = pending/action needed, neutral grey = draft. Dense, minimal UI; no decorative gradients or oversized cards.
10. **Accessibility:** keyboard reachable, visible focus, labelled controls, accessible confirmation dialogs.

## Code conventions

- TypeScript strict; no `any` without a comment explaining why.
- Server Components by default; `"use client"` only where interactivity needs it.
- TanStack Query for client data; query keys live in `src/lib/query-keys.ts`.
- Pure logic (scoring, analytics, eligibility) is framework-free and unit-tested.
- Small files; one component per file; named exports.

## Workflow

- Build phase by phase with `/phase <n>`. Phases are defined in docs/CHECKLIST.md.
- Run `/verify` after each meaningful change and before ticking a phase off.
- Tick checklist items only when they work end-to-end, including in demo mode.
- Record notable decisions in docs/ARCHITECTURE.md (short ADR entries).
- Commit at the end of each green phase. Do not push unless asked.
