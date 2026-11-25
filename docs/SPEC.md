Act as a senior full-stack engineer, software architect and UI/UX designer.

Build a production-ready web application called **PR Command Centre** — a centralised dashboard for managing GitHub pull requests across multiple repositories, organisations and accounts from a single interface.

## 1. Technology stack

- Next.js with App Router
- TypeScript with strict mode
- Tailwind CSS
- shadcn/ui
- Lucide icons
- GitHub GraphQL and REST APIs
- Auth.js for authentication
- TanStack Query for caching and data fetching
- PostgreSQL and Prisma for persistent settings
- Docker for self-hosted deployment

Use current stable, compatible versions of all dependencies.

## 2. Dashboard

Create a modern, professional, responsive dashboard inspired by Linear, GitHub and Vercel.

Include summary cards showing:

- Total open PRs
- Ready to merge
- Awaiting review
- Awaiting my review
- Approved PRs
- Failed CI checks
- Merge conflicts
- Stale PRs
- Draft PRs
- PRs merged this week

Clicking a summary card should automatically filter the PR table.

## 3. Pull request management

Display all pull requests across connected repositories in a single table.

Include the following columns:

- Repository and organisation
- PR number and title
- Author and avatar
- Source and target branches
- Review status
- CI/CD status
- Merge readiness
- Merge conflicts
- Unresolved conversations
- Lines added and removed
- Labels
- Creation date
- Last activity
- Quick actions

Support sorting, pagination, column visibility, grouping, multi-select and configurable table density.

## 4. Filtering and saved views

Provide instant search and advanced filtering by:

- Organisation
- Repository
- Author
- Reviewer
- Labels
- Branch
- Review status
- CI status
- Merge readiness
- PR age
- Draft status
- Bot-generated PRs

Include predefined views:

- All pull requests
- My pull requests
- Needs my review
- Ready to merge
- Blocked
- Failed checks
- Merge conflicts
- Stale pull requests
- Dependabot and Renovate
- Recently merged

Allow users to create, rename, save and delete custom views.

## 5. Pull request detail panel

Clicking a PR should open a resizable side panel without navigating away from the dashboard.

Display:

- PR description with rendered Markdown
- Review history
- Comments and conversations
- Changed files
- Syntax-highlighted code diffs
- Commits
- CI/CD checks with links to logs
- Requested reviewers
- Merge requirements
- Timeline of activity

Allow users to perform authorised GitHub actions directly from the panel:

- Approve
- Request changes
- Submit comments
- Request reviewers
- Assign users
- Add or remove labels
- Convert to draft
- Mark ready for review
- Update branch
- Merge
- Squash and merge
- Rebase and merge
- Close or reopen

Always respect GitHub permissions, branch protection rules, required checks and approval requirements.

## 6. Bulk operations

Allow users to select multiple pull requests and perform bulk actions:

- Merge eligible PRs
- Approve eligible PRs
- Assign reviewers
- Apply labels
- Close PRs
- Update branches

Before executing any bulk operation, display a confirmation modal showing affected PRs, eligibility and potential blockers.

Never bypass branch protection or required reviews. Revalidate merge eligibility immediately before execution.

Provide individual success and failure results for every PR.

## 7. Repository and account management

Support:

- Multiple GitHub organisations
- Personal repositories
- Private repositories
- Multiple GitHub accounts
- Repository inclusion and exclusion
- Favourite repositories
- Organisation switching
- Repository grouping
- Automatic repository discovery

Use GitHub App installations where appropriate for organisation access, with secure user authentication for user-attributed actions.

## 8. Smart PR prioritisation

Automatically categorise PRs into actionable groups:

- Ready to merge
- Needs your attention
- Waiting on someone else
- Failing checks
- Merge conflicts
- Changes requested
- Stale
- Work in progress

Implement a transparent priority score based on PR age, review status, CI status, unresolved conversations and configurable repository importance.

Make the scoring rules configurable.

## 9. Analytics

Create an analytics page displaying:

- Average time to merge
- Average time to first review
- PR throughput
- Review turnaround time
- Open PR trends
- Stale PR trends
- PR activity by repository
- CI failure rates
- PR age distribution

Include configurable date ranges and repository filters.

Clearly define how each metric is calculated.

## 10. Notifications

Implement an in-app notification centre for:

- New review requests
- PR approvals
- Failed checks
- PRs becoming ready to merge
- Merge conflicts
- New comments
- Stale PRs

Provide optional Slack and Microsoft Teams webhook integrations.

Allow users to configure notification preferences.

## 11. UI and UX requirements

Use a premium, minimalist developer-focused design.

Include:

- Collapsible left sidebar
- Global search
- Command palette using Cmd/Ctrl + K
- Dark and light modes
- Responsive layouts
- Keyboard shortcuts
- Status indicators
- Loading skeletons
- Toast notifications
- Empty states
- Accessible confirmation dialogs
- Clear error handling
- Automatic and manual refresh
- Compact and comfortable display modes

Use green for successful checks, red for failures, amber for pending actions and neutral grey for drafts.

Avoid excessive gradients, oversized cards and unnecessary decorative elements. Prioritise information density and usability.

## 12. Security and performance

- Never expose GitHub credentials to the browser.
- Encrypt sensitive credentials at rest.
- Use least-privilege GitHub permissions.
- Validate all server-side inputs.
- Verify GitHub webhook signatures.
- Implement CSRF protection where applicable.
- Respect GitHub API rate limits.
- Implement caching, pagination and exponential backoff.
- Prevent duplicate mutation requests.
- Maintain an audit log for write operations.
- Isolate user and organisation data.
- Never log access tokens or sensitive repository content.
- Treat PR descriptions, comments and source code as untrusted content.

Use webhooks where possible, with configurable polling as a fallback.

## 13. Demo mode

Provide a fully functional demo mode that does not require GitHub authentication.

Generate realistic mock data containing at least:

- 5 repositories
- 2 organisations
- 50 pull requests
- 10 developers
- Various review statuses
- Passing and failing CI checks
- Merge conflicts
- Dependabot PRs
- Stale PRs

Ensure all dashboard filters, navigation, analytics and simulated actions work in demo mode.

Clearly distinguish simulated actions from real GitHub operations.

## 14. Deployment

Provide:

- Dockerfile
- Docker Compose configuration
- .env.example
- Database migrations
- Database seed script
- GitHub App configuration instructions
- Local development instructions
- Production deployment instructions
- Comprehensive README
- Automated tests
- GitHub Actions CI workflow

The application should be easy to self-host and deploy.

## 15. Implementation strategy

Build the application in phases:

Phase 1: Project architecture, design system and working demo dashboard.

Phase 2: GitHub authentication, repository discovery and live PR synchronisation.

Phase 3: PR details, code review and individual GitHub actions.

Phase 4: Bulk operations, saved views and notifications.

Phase 5: Analytics, testing, security hardening and deployment.

## Execution instructions

First inspect the existing project directory and preserve any relevant existing functionality.

Then:

1. Define the application architecture.
2. Create the project folder structure.
3. Design the database schema.
4. Implement the dashboard and demo mode.
5. Implement the GitHub integration.
6. Implement the remaining features.
7. Run linting, type checking, tests and production builds.
8. Fix discovered errors.
9. Document the setup and deployment process.

Do not simply provide code snippets, architectural suggestions or a tutorial. Create the actual application files in the workspace.

Do not leave placeholder buttons or non-functional UI elements. If a feature requires external credentials, implement the integration and provide a working simulated alternative in demo mode.

Verify GitHub API capabilities before implementing mutations. Clearly document any API limitations.

Make sensible engineering decisions independently. Only ask questions when a genuinely blocking decision or credential is required.

Maintain an implementation checklist and update it as you progress.

Start building now.