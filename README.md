<h1 align="center">BranchOps</h1>

<p align="center">
  <img src="docs/logo-small.png" alt="BranchOps logo" width="180">
</p>

<p align="center"><em>Self-hosted dashboard for GitHub pull requests across many repositories, organisations and accounts.</em></p>

<p align="center">
  <a href="https://github.com/iamenr0s/branchops/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/iamenr0s/branchops/ci.yml?branch=main&label=CI"></a>
  <img alt="Last commit" src="https://img.shields.io/github/last-commit/iamenr0s/branchops">
  <img alt="Stars" src="https://img.shields.io/github/stars/iamenr0s/branchops?style=flat">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-green"></a>
</p>

<p align="center">
  <a href="https://codecov.io/gh/iamenr0s/branchops"><img alt="Coverage" src="https://codecov.io/gh/iamenr0s/branchops/graph/badge.svg"></a>
  <a href="https://www.codefactor.io/repository/github/iamenr0s/branchops"><img alt="CodeFactor" src="https://www.codefactor.io/repository/github/iamenr0s/branchops/badge"></a>
  <a href="renovate.json"><img alt="Renovate" src="https://img.shields.io/badge/renovate-enabled-brightgreen?logo=renovate"></a>
  <a href="SECURITY.md#verifying-the-images"><img alt="Images signed with cosign" src="https://img.shields.io/badge/images-signed%20with%20cosign-2f80ed?logo=sigstore&logoColor=white"></a>
  <img alt="Trivy" src="https://img.shields.io/badge/scanned%20with-Trivy-1904DA?logo=aquasecurity&logoColor=white">
  <img alt="Semgrep" src="https://img.shields.io/badge/SAST-Semgrep-2DB1A0?logo=semgrep&logoColor=white">
</p>

<p align="center">
  <img alt="Next.js" src="https://img.shields.io/badge/Next.js-000000?logo=nextdotjs&logoColor=white">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white">
  <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind_CSS-06B6D4?logo=tailwindcss&logoColor=white">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white">
  <img alt="Prisma" src="https://img.shields.io/badge/Prisma-2D3748?logo=prisma&logoColor=white">
  <img alt="Docker" src="https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white">
  <img alt="Podman" src="https://img.shields.io/badge/Podman-892CA0?logo=podman&logoColor=white">
</p>

BranchOps puts every open pull request you care about, across repositories, organisations and GitHub
accounts, into one dense table. You can see what is ready to merge, what is waiting on you and what is broken, and act
on it without opening GitHub.

It runs in **demo mode** out of the box, with generated data and simulated actions, so you can try everything without a
GitHub account.

## Features

* One PR table across repositories: sorting, grouping, column visibility, density, multi-select
* Summary of the merge pipeline, instant search, advanced filters, predefined and saved custom views
* Detail panel with rendered description, reviews, threads, syntax-highlighted diffs, commits, checks and timeline
* Review and merge actions from the panel, always within GitHub permissions, branch protection and required checks
* Bulk merge, approve, label, assign, close and update branch, with eligibility re-checked before each one
* Transparent, configurable priority score and smart categories
* Notifications in-app, to Slack and to Microsoft Teams
* Analytics: time to merge, time to first review, throughput, CI failure rate, PR age, with documented formulas
* Admin login protecting the whole instance: first-run setup, lockout after failed attempts, password change, optional
  two-step verification (any authenticator app) with recovery codes
* GitHub App sign-in, tokens encrypted at rest, webhooks with polling fallback, audit log of every write

## Quick start

Needs Docker or Podman with Compose.

```sh
git clone https://github.com/iamenr0s/branchops && cd branchops
cat > .env <<EOF
POSTGRES_PASSWORD=$(openssl rand -hex 24)
ADMIN_SETUP_TOKEN=$(openssl rand -hex 24)
ENCRYPTION_KEYS=k1:$(openssl rand -base64 32)
EOF
docker compose pull && docker compose up -d
```

This runs the release images published to GitHub's container registry; `docker compose up -d --build` builds them
from the checkout instead.

Compose refuses to start without `POSTGRES_PASSWORD`. Open <http://localhost:3000> and create the admin account that
protects the instance; the form asks for the `ADMIN_SETUP_TOKEN` from `.env`, so nobody else can claim it first.
`ENCRYPTION_KEYS` lets you turn on two-step verification in **Settings → Admin account**
([details](docs/INSTALL.md#admin-login)). With no GitHub settings in `.env`,
the app runs in demo mode: 2 organisations, 5+ repositories, 10+
developers and 200+ pull requests (open, merged and closed) with mixed review states, CI results, conflicts,
Dependabot/Renovate and stale PRs. Every write action works and is labelled **Simulated** in toasts, dialogs and the
audit log; nothing is sent to GitHub. Demo data lives in memory and resets when the server restarts.

To connect real GitHub accounts, see [Install and configure](docs/INSTALL.md).

## Documentation

| | |
|---|---|
| [Install and configure](docs/INSTALL.md) | Connecting GitHub, environment variables, production deployment, reverse proxy, backups |
| [GitHub App setup](docs/GITHUB_APP_SETUP.md) | Registering the GitHub App: permissions, webhook events, callback URL |
| [Development](docs/DEVELOPMENT.md) | Running from source, commands, tests |
| [Architecture](docs/ARCHITECTURE.md) | Data flow, demo vs live data source, caching, decision records |
| [GitHub API limitations](docs/GITHUB_API_LIMITATIONS.md) | What each action needs from the GitHub API, and what it cannot do |
| [Analytics](docs/ANALYTICS.md) | How each metric is calculated |
| [Specification](docs/SPEC.md) and [checklist](docs/CHECKLIST.md) | Product specification and implementation status |

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for the local checks and the pull request checklist.
This project follows the [Contributor Covenant Code of Conduct](CODE_OF_CONDUCT.md).

## Security

See [SECURITY.md](SECURITY.md). Report vulnerabilities privately through a GitHub security advisory, not in a public
issue.

## License

This project is licensed under the [MIT License](LICENSE).

## Author Information

Author: iamenr0s
