---
description: Run lint, type check, tests and production build, then fix failures
---

Run the full verification loop and fix what fails:

1. `pnpm lint`
2. `pnpm typecheck`
3. `pnpm test`
4. `pnpm build`
5. If Playwright is set up and the change touched UI flows: `pnpm test:e2e`

For each failure, fix the root cause (do not silence rules, skip tests or add `@ts-ignore` unless you explain why in a comment). Re-run until all steps pass.

Report a short table: step, result, fixes made.
