# src/server

Server-only code. Every file starts with `import "server-only"`.

Every mutation in `actions/` follows this order, with no shortcuts:

1. Parse input with a zod schema from `src/lib/validation`.
2. Load the session; confirm the user can access the target account/org/repo (data isolation).
3. Check and record the idempotency key; return the previous result on a duplicate.
4. Revalidate eligibility against current state (fresh fetch, not cache).
5. Execute through `PRDataSource`.
6. Write an audit log entry (actor, action, target, result, simulated flag; never tokens or content).
7. Return a typed `ActionResult` (per-PR results for bulk operations).
