# Contributing

Thanks for taking the time to contribute to PR Command Centre!

## Getting started

1. Fork the repository and create your branch from `main`.
2. Set up Node.js 26, pnpm 12 and Docker or Podman, then follow [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).
   Demo mode needs no GitHub account and no database, so `pnpm install && pnpm dev` is enough for most UI work.

## Making changes

- Keep changes small and focused: one topic per pull request.
- The layout and the reasons behind it are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). A few rules hold everywhere:
  - UI and services talk only to the `PRDataSource` interface; components must not know whether GitHub or demo data is
    behind it.
  - Credentials stay on the server. Code under `src/lib/github`, `src/lib/crypto` and `src/server` starts with
    `import "server-only"`; never send tokens to the browser, log them or put them in error messages.
  - Every mutation goes through `src/server/actions`: validation, authorisation and data isolation, an idempotency
    key, a re-check against live GitHub state, then the audit log.
  - Never bypass GitHub permissions, branch protection, required checks, required reviews or merge queues.
  - Before adding a GitHub call, confirm it in the GitHub docs and record what you found in
    [docs/GITHUB_API_LIMITATIONS.md](docs/GITHUB_API_LIMITATIONS.md).
  - PR bodies, comments, file names and diffs are untrusted: render Markdown through the sanitised `Markdown`
    component, never `dangerouslySetInnerHTML`.
  - Every feature must also work in demo mode, with simulated actions labelled "Simulated".
  - No placeholders: no dead buttons or fake handlers.
  - Status colours: green success, red failure, amber pending or action needed, grey draft. Controls must be
    keyboard-reachable and labelled.
- Add or update tests with your change: pure logic (scoring, analytics, filters, eligibility) gets unit tests, user
  flows get a Playwright test in demo mode.
- After changing `prisma/schema.prisma`, create a migration with `pnpm db:migrate`.
- Dependencies are kept current by Renovate; add new ones only when the code really needs them.

## Testing

Before opening a pull request, run the same checks CI runs:

```bash
pnpm lint
pnpm typecheck
pnpm test        # unit and integration tests
pnpm build
pnpm test:e2e    # Playwright against demo mode
```

If you touch the `Dockerfile` or `docker-compose.yml`, also check that the stack builds and starts:

```bash
docker compose up --build
```

## Submitting a pull request

1. Make sure the checks above pass locally.
2. Use a [Conventional Commits](https://www.conventionalcommits.org/) title, for example `fix(pr-table): ...`.
3. Describe what changed and why, and how you tested it, including in demo mode.
4. A maintainer will review your PR; CI must be green before merge.

## Reporting bugs and requesting features

Open an issue with the steps to reproduce, what you expected, and what happened. Say whether you were in demo mode or
connected to GitHub, and how you run it (`pnpm dev`, Docker or Podman).

For security problems, do not open a public issue; see [SECURITY.md](SECURITY.md#reporting-a-vulnerability).

## Code of Conduct

This project follows the [Contributor Covenant Code of Conduct](CODE_OF_CONDUCT.md). By participating you agree to
abide by it.
