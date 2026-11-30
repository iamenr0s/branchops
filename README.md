# PR Command Centre

A self-hostable dashboard for managing GitHub pull requests across many repositories, organisations and accounts from
one interface: a dense PR table with filters and saved views, a detail panel with diffs and review actions, bulk
operations, smart prioritisation, notifications (in-app, Slack, Microsoft Teams) and analytics.

It runs in **demo mode** out of the box, with generated data and simulated actions, so you can try everything without a
GitHub account.

## Contents

- [Quick start (demo)](#quick-start-demo)
- [Local development](#local-development)
- [Connecting GitHub](#connecting-github)
- [Configuration](#configuration)
- [Production deployment](#production-deployment)
- [Testing](#testing)
- [Project documentation](#project-documentation)

## Quick start (demo)

Requires Docker (or Podman) with Compose.

```sh
echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)" > .env
docker compose up --build
```

Compose refuses to start without `POSTGRES_PASSWORD`. Open <http://localhost:3000>. With no GitHub settings in `.env`,
the app runs in demo mode: 2 organisations, 5+ repositories, 10+
developers and 200+ pull requests (open, merged and closed) with mixed review states, CI results, conflicts,
Dependabot/Renovate and stale PRs. Every write action works and is labelled **Simulated** in toasts, dialogs and the
audit log; nothing is sent to GitHub. Demo data lives in memory and resets when the server restarts.

## Local development

Requirements: Node.js 26, pnpm 12, Docker (for PostgreSQL).

```sh
cp .env.example .env          # demo mode by default; set POSTGRES_PASSWORD and put it in DATABASE_URL too
pnpm install
docker compose up -d db       # PostgreSQL on 127.0.0.1:5432
pnpm db:migrate               # apply migrations (creates new ones when the schema changes)
pnpm db:seed                  # checks the schema and removes expired rows; no data to insert
pnpm dev                      # http://localhost:3000
```

| Task | Command |
|---|---|
| Dev server | `pnpm dev` |
| Lint | `pnpm lint` |
| Type check | `pnpm typecheck` |
| Unit and integration tests | `pnpm test` |
| End-to-end tests (demo mode) | `pnpm test:e2e` |
| Production build | `pnpm build` then `pnpm start` |
| Migrations / seed | `pnpm db:migrate` / `pnpm db:seed` |
| Full stack in containers | `docker compose up --build` |

Demo mode does not need the database; live GitHub mode does (sessions, accounts, settings, audit log).

## Connecting GitHub

Live mode uses one GitHub App for sign-in, organisation access and user-attributed actions. Follow
[docs/GITHUB_APP_SETUP.md](docs/GITHUB_APP_SETUP.md) to register it (permissions, webhook events, callback URL), then
fill in the GitHub section of `.env` and set `DEMO_MODE=false`. Visitors can still choose **Explore the demo** on the
sign-in page.

All GitHub calls happen on the server. Tokens are encrypted at rest (AES-256-GCM), never sent to the browser and never
logged. Every action respects GitHub permissions, branch protection, required checks and reviews, and merge queues;
there is no admin-override merge.

## Configuration

All settings are environment variables; `.env.example` documents each one.

| Variable | Required | Purpose |
|---|---|---|
| `POSTGRES_PASSWORD` | `docker compose` | Password of the bundled PostgreSQL; URL-safe characters (`openssl rand -hex 24`) |
| `DATABASE_URL` | live mode | PostgreSQL connection string (`pnpm dev` / `pnpm db:*`; Compose builds its own) |
| `DEMO_MODE` | no | `true` (default) forces demo mode; `false` makes GitHub sign-in the default |
| `AUTH_SECRET` | live mode | Auth.js session and CSRF secret (`openssl rand -base64 32`) |
| `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` | live mode | The GitHub App's OAuth client ID and secret |
| `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_PRIVATE_KEY` | live mode | GitHub App identity and private key |
| `GITHUB_WEBHOOK_SECRET` | recommended | Verifies webhook deliveries (`X-Hub-Signature-256`) |
| `ENCRYPTION_KEYS` | live mode | Token encryption keys, `id:base64key[,old-id:old-key]` (first encrypts, all decrypt) |
| `POLL_INTERVAL_SECONDS` | no | Polling fallback for missed webhooks; `0` disables (default 300) |
| `APP_PORT` | no | Host port for `docker compose` (default 3000) |

If any live-mode variable is missing, the app runs in demo mode only.

In-app settings (per user, stored in PostgreSQL): repository inclusion, favourites, groups and importance; saved
views; priority-score rules and stale threshold; notification preferences and Slack/Teams webhooks.

## Production deployment

The image is a multi-stage build of Next.js' standalone output, running as the unprivileged `node` user with a
built-in health check on `/api/health`.

1. On the server, clone the repository and create `.env` from `.env.example` with live-mode values (see
   [Connecting GitHub](#connecting-github)), including a strong `POSTGRES_PASSWORD` (`openssl rand -hex 24`). To use a
   managed database instead, drop the `db` service and set `DATABASE_URL` in the `migrate` and `app` services.
   PostgreSQL applies `POSTGRES_PASSWORD` only when it first creates the `pgdata` volume; to change it later, run
   `ALTER USER prcc PASSWORD '…'` in the database as well.
2. Start the stack:

   ```sh
   docker compose up -d --build
   ```

   The one-shot `migrate` service runs `prisma migrate deploy` and the seed before `app` starts, so upgrades apply
   migrations automatically: `git pull && docker compose up -d --build`.
   With **podman-compose**, which does not wait for `migrate` to finish, run it first:
   `podman-compose up --build migrate && podman-compose up -d app`.
3. Put a TLS-terminating reverse proxy (Caddy, nginx, Traefik) in front of port 3000 and serve it on the domain used in
   the GitHub App's callback and webhook URLs. The proxy must pass `Host` (or `X-Forwarded-Host`): sign-in callbacks
   and the CSRF origin check use it. HSTS is sent on every response and takes effect once served over HTTPS.
4. Back up the PostgreSQL volume (`pgdata`) and keep `ENCRYPTION_KEYS` safe: without them stored tokens cannot be
   decrypted and users must sign in again.

Without Compose, build and run the image directly:

```sh
docker build --target runner -t pr-command-centre .
docker build --target migrate -t pr-command-centre-migrate .
docker run --rm --env-file .env pr-command-centre-migrate
docker run -d --env-file .env -p 3000:3000 pr-command-centre
```

Security headers (CSP, `X-Frame-Options: DENY`, `nosniff`, referrer and permissions policies, HSTS) are set in
`next.config.ts`. Run a single app instance: caches, rate-limit state and polling are per process (ADR-014, ADR-021).

## Testing

- `pnpm test` runs Vitest unit and integration tests (pure logic, server actions and the GitHub client against mocked
  GitHub responses).
- `pnpm test:e2e` runs Playwright against demo mode. Locally it starts `pnpm dev`; with `CI=true` it runs
  `pnpm start` against a production build.
- GitHub Actions (`.github/workflows/ci.yml`) runs lint, type check, tests, build, end-to-end tests and the Docker build
  on every push to `main` and every pull request.

## Project documentation

- [docs/SPEC.md](docs/SPEC.md): product specification
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): architecture and decision records
- [docs/GITHUB_API_LIMITATIONS.md](docs/GITHUB_API_LIMITATIONS.md): GitHub API capabilities, permissions and limitations
- [docs/GITHUB_APP_SETUP.md](docs/GITHUB_APP_SETUP.md): GitHub App registration
- [docs/ANALYTICS.md](docs/ANALYTICS.md): how each analytics metric is calculated
- [docs/CHECKLIST.md](docs/CHECKLIST.md): implementation checklist
