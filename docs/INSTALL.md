# Install and configure

Connecting GitHub, configuration and production deployment. To try it first, the demo needs only the [quick start](../README.md#quick-start).

## Admin login

Every page, API and action, in demo and live mode, sits behind one local admin account. GitHub sign-in only works
after it. Only the health check (`/api/health`) and GitHub webhooks (signature-verified) are reachable without it.

- **First run:** the first visit to the sign-in page asks you to create the admin (username, and a password of at least
  12 characters). Until you do, anyone who can reach the port could claim it, so finish setup before exposing the
  instance, or set `ADMIN_SETUP_TOKEN`: the setup form then asks for it.
- **Lockout:** 5 failed attempts from one address within 15 minutes lock that address for 30 seconds, doubling on each
  lockout up to 15 minutes; 20 failures for the username from any address lock the username the same way. Lockouts are
  stored in the database, so they survive restarts.
- **Sessions** last 7 days. **Log out** (account menu, or **Settings → Admin account**) ends the admin session, the demo
  choice and any GitHub session.
- **Password and two-step verification:** change them in **Settings → Admin account**. Both need the current password
  (and a current code once two-step verification is on), and log out every other session. Two-step verification uses
  any TOTP authenticator app and gives you 10 single-use recovery codes; it needs `ENCRYPTION_KEYS`, which encrypts
  the authenticator secret (demo-only installs can set just that one variable).
- **Upgrading from a release that stored recovery codes as SHA-256:** codes issued before the upgrade no longer work
  (see [CHANGELOG.md](../CHANGELOG.md)).
  Sign in with your authenticator and choose **Settings → Admin account → Get new recovery codes**.
- **Lost authenticator and recovery codes:** turn two-step verification off from the database:
  `docker compose exec db psql -U prcc -d prcc -c 'UPDATE "AdminUser" SET "totpEnabled" = false, "totpSecretEnc" = NULL, "recoveryCodes" = ARRAY[]::text[]'`.
- **Forgotten password:** delete the admin and set it up again:
  `docker compose exec db psql -U prcc -d prcc -c 'DELETE FROM "AdminUser"'`. This also ends every admin session.

## Connecting GitHub

Live mode uses one GitHub App for sign-in, organisation access and user-attributed actions. Follow
[docs/GITHUB_APP_SETUP.md](GITHUB_APP_SETUP.md) to register it (permissions, webhook events, callback URL), then
fill in the GitHub section of `.env` and set `DEMO_MODE=false`. After the admin login you can still choose
**Explore the demo** on the sign-in page.

All GitHub calls happen on the server. Tokens are encrypted at rest (AES-256-GCM), never sent to the browser and never
logged. Every action respects GitHub permissions, branch protection, required checks and reviews, and merge queues;
there is no admin-override merge.

## Configuration

All settings are environment variables; `.env.example` documents each one.

| Variable | Required | Purpose |
|---|---|---|
| `POSTGRES_PASSWORD` | `docker compose` | Password of the bundled PostgreSQL; URL-safe characters (`openssl rand -hex 24`) |
| `DATABASE_URL` | yes | PostgreSQL connection string (`pnpm dev` / `pnpm db:*`; Compose builds its own) |
| `ADMIN_SETUP_TOKEN` | recommended | Required on the first-run admin setup form when set (`openssl rand -hex 24`) |
| `DEMO_MODE` | no | `true` (default) forces demo mode; `false` makes GitHub sign-in the default |
| `AUTH_SECRET` | live mode | Auth.js session and CSRF secret (`openssl rand -base64 32`) |
| `AUTH_URL` | recommended in production | Public URL of the deployment (e.g. `https://prs.example.com`); Auth.js builds callback URLs from it instead of the request's `Host` header |
| `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` | live mode | The GitHub App's OAuth client ID and secret |
| `GITHUB_APP_SLUG` | recommended | The GitHub App's public slug, for the "Install" link on the accounts page |
| `GITHUB_WEBHOOK_SECRET` | recommended | Verifies webhook deliveries (`X-Hub-Signature-256`) |
| `ENCRYPTION_KEYS` | live mode, admin two-step verification | Token and authenticator-secret encryption keys, `id:base64key[,old-id:old-key]` (first encrypts, all decrypt) |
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
2. Set `BRANCHOPS_VERSION` in `.env` to the release to run (e.g. `0.1.1`; default `latest`), then start the stack
   with the prebuilt images from GitHub's container registry:

   ```sh
   docker compose pull && docker compose up -d
   ```

   To build the images from the checkout instead (e.g. for unreleased changes): `docker compose up -d --build`.
   A local build is tagged with the same image names, so a later `docker compose pull` replaces it.

   The one-shot `migrate` service runs `prisma migrate deploy` and the seed before `app` starts, so upgrades apply
   migrations automatically: raise `BRANCHOPS_VERSION`, then `docker compose pull && docker compose up -d`
   (or `git pull && docker compose up -d --build` when building locally).
   With **podman-compose**, which does not wait for `migrate` to finish, run it first as a one-off container
   (`podman-compose up migrate` would stay attached to `db` and never return):

   ```sh
   podman-compose pull   # or, to build locally: podman-compose build
   podman-compose up -d db && podman-compose run --rm migrate && podman-compose up -d app
   ```
3. Put a TLS-terminating reverse proxy (Caddy, nginx, Traefik) in front of port 3000 and serve it on the domain used in
   the GitHub App's callback and webhook URLs. The proxy must pass `Host` (or `X-Forwarded-Host`): sign-in callbacks
   and the CSRF origin check use it. HSTS is sent on every response and takes effect once served over HTTPS.
4. Back up the PostgreSQL volume (`pgdata`) and keep `ENCRYPTION_KEYS` safe: without them stored tokens cannot be
   decrypted and users must sign in again.

Without Compose, build and run the image directly:

```sh
docker build --target runner -t branchops .
docker build --target migrate -t branchops-migrate .
docker run --rm --env-file .env branchops-migrate
docker run -d --env-file .env -p 3000:3000 branchops
```

Or run the prebuilt images directly. Every release publishes them to GitHub's container registry (`linux/amd64`),
tagged with the version (`0.1.1`), the minor line (`0.1`) and `latest`. Run the `migrate` image of the same version
first:

```sh
docker run --rm --env-file .env ghcr.io/iamenr0s/branchops-migrate:0.1.1
docker run -d --env-file .env -p 3000:3000 ghcr.io/iamenr0s/branchops:0.1.1
```

Security headers (CSP, `X-Frame-Options: DENY`, `nosniff`, referrer and permissions policies, HSTS) are set in
`next.config.ts`. Run a single app instance: caches, rate-limit state and polling are per process (ADR-014, ADR-021).
