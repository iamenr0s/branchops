---
description: Implement one build phase of PR Command Centre (usage: /phase 1)
argument-hint: <phase number 1-5>
---

Implement **Phase $ARGUMENTS** of PR Command Centre.

1. Read the Phase $ARGUMENTS section of docs/CHECKLIST.md and the matching parts of docs/SPEC.md.
2. Inspect what already exists in the repo. Preserve working functionality; do not rewrite finished items.
3. Write a short plan (files to create or change, decisions to record) before editing.
4. Implement every unticked item in the phase. Follow every rule in CLAUDE.md, especially: single `PRDataSource` interface, server-only credentials, the mutation pipeline, demo-mode parity, no placeholder UI.
5. For any GitHub mutation, delegate to the `github-api-verifier` agent first and record its findings in docs/GITHUB_API_LIMITATIONS.md.
6. Add or update tests for new logic (delegate to the `test-writer` agent for larger batches).
7. Run `/verify` and fix everything it reports.
8. For Phase 3 and later, run the `security-reviewer` agent on the changed files and fix confirmed issues. Run the `ui-reviewer` agent after any UI-heavy phase.
9. Tick completed checklist items in docs/CHECKLIST.md and add any new decisions to docs/ARCHITECTURE.md.
10. Finish with a brief summary: what was built, what is left in the phase (if anything) and why.
