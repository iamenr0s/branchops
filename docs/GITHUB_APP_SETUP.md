# GitHub App setup

PR Command Centre uses one **GitHub App** for both sign-in and repository access (ADR-003, ADR-011):

- **Sign-in and user-attributed actions** use the app's OAuth credentials (user-to-server tokens), so reviews, merges
  and comments appear under the signed-in user and are limited to what that user may do.
- **Installations** give the app access to organisations and personal accounts; their repositories are discovered
  automatically.

Without these settings the app runs in demo mode only.

## 1. Register the app

GitHub → Settings → Developer settings → GitHub Apps → **New GitHub App** (for an organisation-owned app:
Organisation settings → Developer settings → GitHub Apps).

| Field | Value |
|---|---|
| GitHub App name | Anything unique, e.g. `acme-pr-command-centre`. Its URL slug becomes `GITHUB_APP_SLUG`. |
| Homepage URL | `<APP_URL>`, e.g. `https://prs.example.com` |
| Callback URL | `<APP_URL>/api/auth/callback/github` |
| Expire user authorization tokens | **On** (tokens are refreshed automatically) |
| Request user authorization (OAuth) during installation | Off (users sign in separately) |
| Webhook → Active | On |
| Webhook URL | `<APP_URL>/api/webhooks/github` (must be reachable from GitHub; otherwise polling keeps data fresh) |
| Webhook secret | A random string, e.g. `openssl rand -hex 32`; becomes `GITHUB_WEBHOOK_SECRET` |
| Where can this app be installed? | "Only on this account", or "Any account" to install it on several organisations |

## 2. Permissions (least privilege)

Repository permissions:

| Permission | Access | Why |
|---|---|---|
| Metadata | Read | Mandatory; repository discovery and branch rules |
| Pull requests | Read and write | List PRs, reviews, comments, review requests, assignees, labels, draft/ready, close/reopen, update branch |
| Contents | Read and write | Merging (there is no narrower permission); update branch writes to the head repository |
| Checks | Read | CI status and check-run log links |
| Commit statuses | Read | Legacy CI statuses |

No organisation or account permissions are needed. Issues write is not needed: Pull requests write covers comments,
labels and assignees on PRs. Details and sources: [GITHUB_API_LIMITATIONS.md](GITHUB_API_LIMITATIONS.md).

GitHub limits every user token to the intersection of the app's and the user's permissions: a user with read access
can view PRs but their writes are refused by GitHub, and the UI explains why.

## 3. Webhook events

Subscribe to: **Pull request**, **Pull request review**, **Pull request review comment**, **Pull request review
thread**, **Check suite**, **Check run**, **Status**, **Push**. `installation`, `installation_repositories` and
`github_app_authorization` are always delivered and need no selection.

Deliveries are verified with `X-Hub-Signature-256` and de-duplicated by delivery id. If webhooks cannot reach the
server, set `POLL_INTERVAL_SECONDS` (default 300) and data is refreshed by polling.

## 4. Credentials → environment

On the app's settings page:

| Value | Variable |
|---|---|
| App ID | `GITHUB_APP_ID` |
| Public link slug (`github.com/apps/<slug>`) | `GITHUB_APP_SLUG` |
| Client ID | `AUTH_GITHUB_ID` |
| Client secret (Generate a new client secret) | `AUTH_GITHUB_SECRET` |
| Private key (Generate a private key, `.pem`) | `GITHUB_APP_PRIVATE_KEY` (literal `\n` line breaks are accepted) |
| Webhook secret | `GITHUB_WEBHOOK_SECRET` |

Also set `AUTH_SECRET` (`openssl rand -base64 32`), `ENCRYPTION_KEYS` (see below) and `DEMO_MODE=false`.

`ENCRYPTION_KEYS` encrypts stored GitHub tokens with AES-256-GCM: `key1:<base64 32 bytes>`
(`openssl rand -base64 32`). To rotate, prepend a new key (`key2:<new>,key1:<old>`): new writes use the first key,
all listed keys decrypt. Remove the old key only after every user has signed in again or tokens have refreshed (ADR-013).

## 5. Install and sign in

1. Install the app on each organisation or personal account (app page → Install App), choosing all or selected repositories.
2. Open PR Command Centre and sign in with GitHub. Repositories from every installation you can access are discovered.
3. Settings → Accounts lets you connect further GitHub accounts and rediscover repositories; Settings → Repositories
   lets you include, exclude, favourite and group them.

When the app's permissions are raised later, each installation owner must accept the new permissions in GitHub before
the new actions work there.
