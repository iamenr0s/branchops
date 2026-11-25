# Architecture

Short decision records. Add an entry whenever a decision is made or changed.

## Starting decisions

### ADR-001: One data interface for live and demo
`PRDataSource` (in `src/lib/data-source`) defines every read and write the app needs. `GitHubDataSource` and `DemoDataSource` implement it; a factory picks one per request based on session and `DEMO_MODE`. UI and services never branch on mode, which keeps demo mode at full feature parity.

### ADR-002: All writes through a single mutation pipeline
Server actions in `src/server/actions` run: validate (zod) → authorise and isolate data → idempotency check → revalidate eligibility against current state → execute → audit log → typed result. Bulk operations reuse the same pipeline per PR.

### ADR-003: GitHub App for org access, user tokens for attribution
Installation tokens are used for reads and discovery across organisations. User-to-server tokens are used for actions that must be attributed to the user (reviews, comments, merges). All tokens are server-only and encrypted at rest.

### ADR-004: Webhooks first, polling fallback
Webhooks update the cache and notifications; a configurable polling job covers installations without webhook delivery.

## Open questions

- (add as they come up)
