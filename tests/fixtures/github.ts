import type { GqlPullRequest } from "@/lib/github/queries";

/** A complete, deterministic GraphQL PR node; override any field per test. */
export function gqlPullRequest(overrides: Partial<GqlPullRequest> = {}): GqlPullRequest {
  return {
    number: 42,
    title: "Add widget",
    url: "https://github.com/acme/web/pull/42",
    state: "OPEN",
    isDraft: false,
    createdAt: "2026-11-01T10:00:00Z",
    updatedAt: "2026-11-20T10:00:00Z",
    mergedAt: null,
    closedAt: null,
    headRefName: "feature/widget",
    baseRefName: "main",
    additions: 10,
    deletions: 2,
    changedFiles: 3,
    mergeable: "MERGEABLE",
    mergeStateStatus: "CLEAN",
    reviewDecision: "APPROVED",
    author: { __typename: "User", login: "alice", avatarUrl: "https://avatars.example/alice" },
    labels: { nodes: [{ name: "bug", color: "d73a4a" }, null] },
    assignees: { nodes: [{ login: "bob" }] },
    reviewRequests: { nodes: [{ requestedReviewer: { __typename: "User", login: "carol" } }] },
    latestOpinionatedReviews: { nodes: [{ state: "APPROVED", author: { login: "dave" } }] },
    firstReview: { nodes: [{ submittedAt: "2026-11-02T10:00:00Z" }] },
    reviewThreads: { nodes: [{ isResolved: true }] },
    commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
    ...overrides,
  };
}
