import "server-only";
import type { GqlPullRequest, GqlRepository } from "@/lib/github/queries";
import type { CIStatus, Developer, MergeMethod, MergeStateStatus, PullRequest, Repository } from "@/types/pr";

const MERGE_STATES = new Set<MergeStateStatus>(["CLEAN", "HAS_HOOKS", "UNSTABLE", "BEHIND", "BLOCKED", "DIRTY", "DRAFT", "UNKNOWN"]);
const compact = <T,>(items: Array<T | null> | undefined | null): T[] => (items ?? []).filter((x): x is T => x !== null);

export function mapCIStatus(rollup: string | null | undefined): CIStatus {
  switch (rollup) {
    case "SUCCESS":
      return "SUCCESS";
    case "FAILURE":
    case "ERROR":
      return "FAILURE";
    case "PENDING":
    case "EXPECTED":
      return "PENDING";
    default:
      return "NONE";
  }
}

export function mapAuthor(author: GqlPullRequest["author"]): Developer {
  if (!author) return { login: "ghost", name: null, avatarUrl: null, isBot: false };
  const isBot = author.__typename === "Bot";
  // GraphQL returns bot logins without the "[bot]" suffix GitHub shows in the UI.
  const login = isBot && !author.login.endsWith("[bot]") ? `${author.login}[bot]` : author.login;
  return { login, name: null, avatarUrl: author.avatarUrl, isBot };
}

export function mapPullRequest(node: GqlPullRequest, repo: { owner: string; name: string }): PullRequest {
  const reviews = compact(node.latestOpinionatedReviews?.nodes);
  const mergeStateStatus = MERGE_STATES.has(node.mergeStateStatus as MergeStateStatus) ? (node.mergeStateStatus as MergeStateStatus) : "UNKNOWN";
  const fullName = `${repo.owner}/${repo.name}`;
  return {
    id: `${fullName}#${node.number}`,
    number: node.number,
    title: node.title,
    url: node.url,
    owner: repo.owner,
    repo: repo.name,
    repoFullName: fullName,
    author: mapAuthor(node.author),
    headRef: node.headRefName,
    baseRef: node.baseRefName,
    state: node.state,
    isDraft: node.isDraft,
    reviewDecision: node.reviewDecision ?? "NONE",
    approvals: reviews.filter((r) => r.state === "APPROVED").length,
    ciStatus: mapCIStatus(compact(node.commits?.nodes)[0]?.commit.statusCheckRollup?.state),
    mergeable: node.mergeable,
    mergeStateStatus,
    isBehind: mergeStateStatus === "BEHIND",
    unresolvedThreads: compact(node.reviewThreads?.nodes).filter((t) => !t.isResolved).length,
    commentCount: (node.commentTotal?.totalCount ?? 0) + compact(node.reviewThreads?.nodes).reduce((n, t) => n + (t.comments?.totalCount ?? 0), 0),
    additions: node.additions,
    deletions: node.deletions,
    changedFiles: node.changedFiles,
    labels: compact(node.labels?.nodes).map((l) => ({ name: l.name, color: l.color })),
    requestedReviewers: compact(node.reviewRequests?.nodes)
      .map((r) => r.requestedReviewer)
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .map((r) => r.login ?? (r.combinedSlug ? `@${r.combinedSlug}` : ""))
      .filter(Boolean),
    reviewers: [...new Set(reviews.map((r) => r.author?.login).filter((l): l is string => !!l))],
    assignees: compact(node.assignees?.nodes).map((a) => a.login),
    createdAt: node.createdAt,
    updatedAt: node.updatedAt,
    firstReviewAt: compact(node.firstReview?.nodes)[0]?.submittedAt ?? null,
    mergedAt: node.mergedAt,
    closedAt: node.closedAt,
  };
}

export interface RepoSettingsRow {
  included: boolean;
  favourite: boolean;
  group: string | null;
  importance: number;
}

export const DEFAULT_REPO_SETTINGS: RepoSettingsRow = { included: true, favourite: false, group: null, importance: 1 };

export function mapRepository(node: Pick<GqlRepository, "name" | "nameWithOwner" | "isPrivate" | "owner" | "defaultBranchRef" | "mergeCommitAllowed" | "squashMergeAllowed" | "rebaseMergeAllowed">, settings: RepoSettingsRow): Repository {
  const methods: MergeMethod[] = [];
  if (node.mergeCommitAllowed) methods.push("MERGE");
  if (node.squashMergeAllowed) methods.push("SQUASH");
  if (node.rebaseMergeAllowed) methods.push("REBASE");
  return {
    id: node.nameWithOwner,
    owner: node.owner.login,
    name: node.name,
    fullName: node.nameWithOwner,
    isPrivate: node.isPrivate,
    defaultBranch: node.defaultBranchRef?.name ?? "main",
    allowedMergeMethods: methods,
    // Branch protection is not read here (needs extra permissions); live readiness comes from GitHub's
    // mergeStateStatus instead. Phase 3 eligibility reads requirements per PR.
    requiredApprovals: 0,
    requiredChecks: [],
    requireConversationResolution: false,
    requireUpToDate: false,
    ...settings,
  };
}
