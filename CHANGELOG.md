# Changelog

Notable changes to BranchOps. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.1.5] - 2026-12-08

This release extends the security checks run against the application and updates one UI dependency.

### Security

- The OWASP ZAP baseline also scans signed in: the e2e setup creates the admin and logs in through the real form, and
  ZAP crawls the dashboard, analytics, notifications and settings with that session (59 URLs, up from 26). The
  spider does not submit forms, and CI checks the session is still valid afterwards (#121).

### Changed

- Renovate merges digest updates of pinned images and actions by itself once the checks pass (#120).
- radix-ui updated to 1.8.4 (#122).

## [0.1.4] - 2026-12-08

The application is unchanged; this release pins the PostgreSQL image that `docker-compose.yml` runs.

### Upgrade notes

- `docker compose up -d` recreates the `db` container on the pinned image by itself. podman-compose does not: stop the
  stack, remove only the `db` container (`podman rm branchops_db_1`, never the `pgdata` volume), then start it again.
  Your data stays in the volume either way.

### Changed

- The PostgreSQL image (`postgres:17-alpine`) is pinned by digest in `docker-compose.yml` and in CI, like the Node
  base image, and `scripts/security-scan.sh` reads it from `docker-compose.yml`. Same major version: existing data
  volumes need no migration (#118).

## [0.1.3] - 2026-12-08

### Security

- CI runs an OWASP ZAP baseline scan against the built image; an alert not accepted with a reason in `.zap/rules.tsv`
  fails the build (`RUN_ZAP=1 scripts/security-scan.sh` runs it locally). Responses now send
  `Cross-Origin-Resource-Policy: same-origin`, and an e2e test checks the security headers ZAP cannot tell apart (#116).

### Changed

- The Node base image is pinned by digest (`node:26-slim@sha256:…`), declared once and shared by every stage, so a
  rebuild of the same commit cannot pick up a different base image. Renovate proposes digest updates (#115).
- The migrate image shrinks again, from 1.9 GB to about 730 MB: it now holds only the packages migrations and the seed
  load (Prisma, tsx, dotenv, pg) instead of every app and dev dependency. The build fails if pruning would pull in any
  package that is not already in the frozen lockfile (#114).

## [0.1.2] - 2026-12-08

### Changed

- Next.js 16.5.1 (#111).

### Fixed

- The migrate image shrinks from 7 GB to under 2 GB. The release build ran after the Trivy scan and copied its
  1.9 GB database (and the scan reports) into the image, so the pushed image also differed from the one scanned;
  `.dockerignore` now excludes them. Migrate is built from the dependency stage instead of the app build, and the
  `chown -R` that duplicated every file of `/app` into another layer is gone (the app image already copies with
  `--chown`) (#112).

## [0.1.1] - 2026-12-08

Security release: rebuilt images with no known fixable HIGH or CRITICAL vulnerability, now signed. Upgrade by setting
`BRANCHOPS_VERSION=0.1.1` (or leaving it at `latest`) and running `docker compose pull && docker compose up -d`
([docs/INSTALL.md](docs/INSTALL.md) covers podman-compose).

### Added

- Release images are published to GHCR (`ghcr.io/iamenr0s/branchops` and `branchops-migrate`) when a release is
  published (#104), and `docker compose` runs them by default while still able to build locally (#105).

### Security

- Images are scanned with Trivy in CI and before every release push; a fixable HIGH or CRITICAL vulnerability fails
  the build, and `scripts/vuln-score.sh` prints an informational score. The 0.1.0 images had 25 (app) and 41
  (migrate) such findings. They are fixed by applying Debian security updates in the image and dropping the unused
  global npm and pnpm, which bundle a vulnerable `tar`. The migrate image now runs `prisma` directly.
- Released images are signed keyless with cosign and carry a Trivy vulnerability attestation; [SECURITY.md](SECURITY.md)
  shows how to verify them.
- CI also runs semgrep (TypeScript, React, Next.js, OWASP top ten), gitleaks over the whole history and
  `pnpm audit` on shipped dependencies, and runs weekly so new advisories surface without a code change.
  `scripts/security-scan.sh` runs the same checks locally.
- Decryption pins the AES-GCM authentication tag to 16 bytes instead of relying on the Node runtime to reject a
  truncated tag (found by semgrep) (#106).

## [0.1.0] - 2026-12-07

First tagged release: the full dashboard described in the [README](README.md), in demo and live mode.

### Upgrade notes

- **Recovery codes issued before this release no longer work.** Two-step verification recovery codes are now stored
  as scrypt hashes instead of SHA-256 (#103), so codes from an earlier release no longer match. Authenticator codes
  keep working: sign in with your authenticator app and choose **Settings → Admin account → Get new recovery codes**,
  then store the new codes safely. If you have lost both your authenticator and your recovery codes, see
  [Lost authenticator and recovery codes](docs/INSTALL.md) in the install guide.

### Security

- Recovery codes are hashed with scrypt, salted with the admin id (#103).
- Saving a notification preference in demo mode can no longer write to `Object.prototype` (#103).

### Fixed

- Signing in with a corrupted stored password hash that breaks scrypt's N < 2^(16·r) rule now fails the login
  instead of throwing an error (#102).

[Unreleased]: https://github.com/iamenr0s/branchops/compare/v0.1.5...HEAD
[0.1.5]: https://github.com/iamenr0s/branchops/compare/v0.1.4...v0.1.5
[0.1.4]: https://github.com/iamenr0s/branchops/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/iamenr0s/branchops/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/iamenr0s/branchops/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/iamenr0s/branchops/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/iamenr0s/branchops/releases/tag/v0.1.0
