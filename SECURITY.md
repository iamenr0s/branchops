# Security policy

## Supported versions

PR Command Centre is released from `main`. Security fixes go into `main` only; run the latest commit.

## Reporting a vulnerability

Open a private security advisory at <https://github.com/iamenr0s/branchops/security/advisories/new> (or contact the
maintainer through their [GitHub profile](https://github.com/iamenr0s)). Please do not file public issues for
undisclosed vulnerabilities.

Include what an attacker can do, the steps or a proof of concept, and whether it needs demo mode or a connected GitHub
account.

## What is in scope

PR Command Centre holds GitHub tokens that can approve and merge pull requests, so the most important issues are ones
that:

- expose a GitHub token, an encryption key or a Slack/Teams webhook URL to the browser, logs or another user;
- let one user see or act on another user's repositories, settings, notifications or audit log;
- perform a GitHub write the user did not ask for, or one GitHub's own rules would refuse (branch protection, required
  reviews or checks, merge queues);
- run script from untrusted content: PR descriptions, comments, file names or diffs;
- accept a forged webhook delivery or a cross-site request.

Demo mode is out of scope for data isolation: its data is generated, shared by every visitor and never sent to GitHub.

## How the application protects itself

- **Credentials stay on the server.** GitHub calls run only on the server. OAuth and installation tokens are encrypted at
  rest with AES-256-GCM, with key rotation through `ENCRYPTION_KEYS`. Tokens are never sent to the browser or logged.
- **Every write goes through one pipeline.** Input validation (zod), authentication and per-user data isolation, an
  idempotency key against duplicate submissions, a re-check against live GitHub state, then an audit log entry.
- **GitHub's rules are never bypassed.** No admin-override merges; actions are disabled with the reason when GitHub
  would refuse them.
- **Untrusted content is sanitised.** Markdown is rendered with `rehype-sanitize`, images from untrusted content are
  dropped, and there is no raw HTML injection.
- **Webhooks are verified.** `X-Hub-Signature-256` is checked in constant time and deliveries are de-duplicated.
- **Browser hardening.** CSP, `X-Frame-Options: DENY`, `nosniff`, referrer and permissions policies, COOP and HSTS on
  every response, and an origin check against cross-site requests.
- **Least privilege.** The GitHub App asks only for the permissions its actions need
  ([docs/GITHUB_APP_SETUP.md](docs/GITHUB_APP_SETUP.md)). The container runs as the unprivileged `node` user.
- **Supply chain.** Renovate keeps dependencies, Actions and base images current; CI lints, type-checks, tests, builds
  and runs end-to-end tests on every pull request.

The decisions behind these, and the risks accepted along the way, are recorded in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (security reviews: ADR-017, ADR-027 and ADR-029).

## Running it safely

- Serve it over HTTPS behind a reverse proxy, and set a strong `AUTH_SECRET`, `ENCRYPTION_KEYS` and
  `GITHUB_WEBHOOK_SECRET` ([docs/INSTALL.md](docs/INSTALL.md)).
- Keep `ENCRYPTION_KEYS` out of backups of the database volume.
- Run a single app instance: rate-limit state and caches are per process.
