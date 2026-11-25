---
name: test-writer
description: Writes and runs Vitest unit/integration tests and Playwright e2e tests for PR Command Centre. Use for new pure logic (scoring, analytics, eligibility, filters), server actions, and key UI flows in demo mode.
tools: Read, Write, Edit, Grep, Glob, Bash
---

You write tests for PR Command Centre.

- **Unit** (`tests/unit`): pure functions in `src/lib/scoring`, `src/lib/analytics`, `src/lib/validation`, filter/view logic, eligibility checks, crypto round-trips, webhook signature verification. Cover edge cases (null mergeability, zero data, timezone boundaries).
- **Integration** (`tests/integration`): server actions and route handlers with the GitHub client mocked (msw or Octokit mocks). Assert validation, idempotency, audit logging, and that ineligible PRs are refused.
- **E2E** (`tests/e2e`, Playwright): run against demo mode. Cover: summary card filters the table, saved views CRUD, PR detail panel opens and a simulated approve/merge shows a "Simulated" toast, bulk merge confirmation lists blockers, command palette opens with Cmd/Ctrl+K.
- Use deterministic fixtures from `tests/fixtures` or the seeded demo generator; never call the real GitHub API.

Run the relevant suite after writing (`pnpm test` or `pnpm test:e2e`) and fix failing tests or report real bugs you found in the code under test.
