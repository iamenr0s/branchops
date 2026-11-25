# GitHub API capabilities and limitations

Every GitHub action must be verified here before it is implemented (use `/verify-github-api <capability>`). Notes marked `unverified` are starting hints only.

| Capability | API (REST / GraphQL) | Permissions | Preconditions & limitations | Status | Source |
|---|---|---|---|---|---|
| Approve / request changes / comment review | | | Cannot approve or request changes on your own PR | unverified | |
| Submit PR comment | | | | unverified | |
| Request reviewers | | | | unverified | |
| Assign users | | | | unverified | |
| Add / remove labels | | | | unverified | |
| Convert to draft | | | Believed GraphQL-only | unverified | |
| Mark ready for review | | | Believed GraphQL-only | unverified | |
| Update branch | | | Merge vs rebase update methods may differ by API | unverified | |
| Merge / squash / rebase | | | Allowed methods are per-repo settings; merge queues need a different flow | unverified | |
| Close / reopen | | | | unverified | |
| Read mergeability | | | Mergeable state is computed asynchronously and may be unknown at first read | unverified | |
| Branch protection / rulesets | | | Reading rules may need extra permissions | unverified | |
| Check runs and statuses | | | Checks API and legacy statuses are separate | unverified | |
