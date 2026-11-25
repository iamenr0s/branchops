---
description: Verify a GitHub API capability before implementing it (usage: /verify-github-api convert PR to draft)
argument-hint: <capability>
---

Use the `github-api-verifier` agent to verify this capability: **$ARGUMENTS**

It must confirm the exact REST endpoint or GraphQL mutation, required token/App permissions, preconditions, error cases and limitations, and record the result in docs/GITHUB_API_LIMITATIONS.md. Then summarise the finding here.
