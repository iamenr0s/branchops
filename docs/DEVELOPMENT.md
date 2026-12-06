# Development

Running BranchOps from source, and the test suites. For running it as a service, see [INSTALL.md](INSTALL.md).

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

## Testing

- `pnpm test` runs Vitest unit and integration tests (pure logic, server actions and the GitHub client against mocked
  GitHub responses, live-mode services against an in-memory Prisma) in Node, and React component tests
  (`tests/components`) in jsdom. Run one side with `pnpm test --project node` or `--project dom` (ADR-032).
- `pnpm test:e2e` runs Playwright against demo mode. Locally it starts `pnpm dev`; with `CI=true` it runs
  `pnpm start` against a production build. It needs a migrated database: a setup step creates the admin `e2e-admin`
  on a fresh one, or logs in with `E2E_ADMIN_USERNAME` / `E2E_ADMIN_PASSWORD` when the database already has an admin.
  `E2E_PORT` runs the test server on another port (default 3000), e.g. when a dev server or container already uses it.
- GitHub Actions (`.github/workflows/ci.yml`) runs lint, type check, tests, build, end-to-end tests and the Docker build
  on every push to `main` and every pull request.
