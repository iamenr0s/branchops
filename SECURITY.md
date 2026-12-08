# Security policy

## Supported versions

BranchOps is released from `main`. Security fixes go into `main` only; run the latest commit.

## Reporting a vulnerability

Open a private security advisory at <https://github.com/iamenr0s/branchops/security/advisories/new> (or contact the
maintainer through their [GitHub profile](https://github.com/iamenr0s)). Please do not file public issues for
undisclosed vulnerabilities.

Include what an attacker can do, the steps or a proof of concept, and whether it needs demo mode or a connected GitHub
account.

## What is in scope

BranchOps holds GitHub tokens that can approve and merge pull requests, so the most important issues are ones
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
- **Supply chain.** Renovate keeps dependencies, Actions and base images current and pins Actions to commit hashes and the Node and PostgreSQL images to digests; CI
  lints, type-checks, tests, builds and runs end-to-end tests on every pull request.

The decisions behind these, and the risks accepted along the way, are recorded in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (security reviews: ADR-017, ADR-027 and ADR-029).

## Automated checks

CI runs these on every pull request, on `main` and weekly (new advisories appear without a code change);
`scripts/security-scan.sh` runs the same ones locally and reports a missing tool as skipped, never as passed.

| Check | What it gates |
|---|---|
| Trivy image scan | any fixable HIGH or CRITICAL vulnerability in the app or migrate image fails CI, and blocks the release push |
| `scripts/vuln-score.sh` | an informational 0–100 score from the Trivy report (this project's own weighting; the scan above is the gate) |
| semgrep | TypeScript, React, Next.js and OWASP top ten rules over `src/` |
| gitleaks | secrets anywhere in the git history; known test fixtures are listed in `.gitleaksignore` |
| `pnpm audit --prod` | known advisories (moderate and above) in shipped dependencies |
| OWASP ZAP baseline | passive scans of the built image in demo mode, signed out (sign-in, redirects, headers) and signed in as the admin (dashboard, analytics, notifications, settings; the spider does not submit forms); any alert not accepted with a reason in `.zap/rules.tsv` fails CI. Locally: `RUN_ZAP=1 scripts/security-scan.sh` |

These find known-vulnerable packages, common coding mistakes, leaked secrets and missing browser protections. ZAP's
baseline is passive: it reads responses and sends no attacks. They do not find logic flaws,
problems in how you deploy it, or anything a second user would need to trigger. They are not a penetration test.

## Verifying the images

Released images on GHCR are signed keyless with [cosign](https://docs.sigstore.dev/) by the release workflow and carry
the Trivy scan as a vulnerability attestation. A signature proves the image was built by this repository's workflow,
not that its contents are free of bugs. Verify before you run it (replace `<tag>`; repeat for `branchops-migrate`):

```sh
cosign verify ghcr.io/iamenr0s/branchops:<tag> \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github.com/iamenr0s/branchops/\.github/workflows/release\.yml@'
cosign verify-attestation --type vuln ghcr.io/iamenr0s/branchops:<tag> \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github.com/iamenr0s/branchops/\.github/workflows/release\.yml@'
```

Images published before signing was added (0.1.0) are not signed.

## Running it safely

- Serve it over HTTPS behind a reverse proxy, and set a strong `AUTH_SECRET`, `ENCRYPTION_KEYS` and
  `GITHUB_WEBHOOK_SECRET` ([docs/INSTALL.md](docs/INSTALL.md)).
- Keep `ENCRYPTION_KEYS` out of backups of the database volume.
- Run a single app instance: rate-limit state and caches are per process.
