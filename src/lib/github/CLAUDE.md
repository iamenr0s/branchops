# src/lib/github

Server-only GitHub client. Every file starts with `import "server-only"`.

- Verify an endpoint or mutation in docs/GITHUB_API_LIMITATIONS.md before using it; if it is not `verified`, run the `github-api-verifier` agent first.
- Prefer batched GraphQL queries for PR lists; use REST where GraphQL lacks the operation.
- All requests go through the shared wrapper: rate-limit tracking, exponential backoff with jitter on 403/429/5xx, honour `retry-after` and `x-ratelimit-reset`, in-flight request de-duplication.
- Never log tokens, auth headers, or repository file contents. Redact in errors.
- Map GitHub errors to typed domain errors the UI can explain (permission denied, protected branch, checks pending, conflict, rate limited).
- Never pass admin/bypass flags on merges.
