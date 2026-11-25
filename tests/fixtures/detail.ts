import type { PullRequest } from "@/types/pr";
import type { PullRequestDetail } from "@/types/pr-detail";

export const VIEWER = "viewer";
export const AUTHOR = "alice";

/** An open, mergeable PR authored by `alice` that satisfies every rule. */
export function prFixture(overrides: Partial<PullRequest> = {}): PullRequest {
  return {
    id: "acme/web#42",
    number: 42,
    title: "Add widget",
    url: "https://github.com/acme/web/pull/42",
    owner: "acme",
    repo: "web",
    repoFullName: "acme/web",
    author: { login: AUTHOR, name: "Alice", avatarUrl: null, isBot: false },
    headRef: "feature/widget",
    baseRef: "main",
    state: "OPEN",
    isDraft: false,
    reviewDecision: "APPROVED",
    approvals: 1,
    ciStatus: "SUCCESS",
    mergeable: "MERGEABLE",
    mergeStateStatus: "CLEAN",
    isBehind: false,
    unresolvedThreads: 0,
    commentCount: 0,
    additions: 10,
    deletions: 2,
    changedFiles: 3,
    labels: [{ name: "bug", color: "d73a4a" }],
    requestedReviewers: [],
    reviewers: ["dave"],
    assignees: [],
    createdAt: "2026-11-01T10:00:00Z",
    updatedAt: "2026-11-20T10:00:00Z",
    firstReviewAt: "2026-11-02T10:00:00Z",
    mergedAt: null,
    closedAt: null,
    ...overrides,
  };
}

export function detailFixture(overrides: Omit<Partial<PullRequestDetail>, "pr"> & { pr?: Partial<PullRequest> } = {}): PullRequestDetail {
  const { pr, ...rest } = overrides;
  return {
    pr: prFixture(pr),
    nodeId: "PR_kwDOAAAB",
    body: "Adds a widget.",
    headSha: "a".repeat(40),
    reviews: [],
    comments: [],
    threads: [],
    commits: [],
    commitsTruncated: false,
    checks: [
      { name: "build", state: "SUCCESS", required: true, url: null, summary: null },
      { name: "lint", state: "SUCCESS", required: false, url: null, summary: null },
    ],
    timeline: [],
    viewerPermission: "WRITE",
    allowedMergeMethods: ["MERGE", "SQUASH", "REBASE"],
    viewerCanUpdateBranch: null,
    mergeQueueEnabled: false,
    requiredApprovals: 1,
    requireConversationResolution: true,
    requireUpToDate: false,
    availableLabels: [
      { name: "bug", color: "d73a4a" },
      { name: "enhancement", color: "a2eeef" },
    ],
    assignableUsers: [VIEWER, AUTHOR, "bob"],
    ...rest,
  };
}
