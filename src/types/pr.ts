// Domain types shared by server and client. Dates are ISO strings so values serialise unchanged.

export type ReviewDecision = "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED" | "NONE";
export type CIStatus = "SUCCESS" | "FAILURE" | "PENDING" | "NONE";
export type Mergeable = "MERGEABLE" | "CONFLICTING" | "UNKNOWN";
export type PRState = "OPEN" | "MERGED" | "CLOSED";
export type MergeMethod = "MERGE" | "SQUASH" | "REBASE";

/** Mirrors GitHub's `MergeStateStatus` enum; authoritative in live mode, simulated in demo mode. */
export type MergeStateStatus =
  | "CLEAN"
  | "HAS_HOOKS"
  | "UNSTABLE"
  | "BEHIND"
  | "BLOCKED"
  | "DIRTY"
  | "DRAFT"
  | "UNKNOWN";

/** Derived, user-facing readiness. */
export type MergeReadiness = "READY" | "BLOCKED" | "PENDING" | "DRAFT" | "CLOSED";

export interface Developer {
  login: string;
  name: string | null;
  avatarUrl: string | null;
  isBot: boolean;
}

export interface Organisation {
  login: string;
  name: string;
  avatarUrl: string | null;
  kind: "ORGANIZATION" | "USER";
}

export interface Repository {
  id: string;
  owner: string;
  name: string;
  fullName: string;
  isPrivate: boolean;
  defaultBranch: string;
  allowedMergeMethods: MergeMethod[];
  requiredApprovals: number;
  requiredChecks: string[];
  requireConversationResolution: boolean;
  requireUpToDate: boolean;
}

export interface Label {
  name: string;
  /** Hex colour without '#', as GitHub returns it. */
  color: string;
}

export interface PullRequest {
  /** Stable id: `owner/repo#number`. */
  id: string;
  number: number;
  title: string;
  /** GitHub URL; null for demo data, which has no real GitHub page. */
  url: string | null;
  owner: string;
  repo: string;
  repoFullName: string;
  author: Developer;
  headRef: string;
  baseRef: string;
  state: PRState;
  isDraft: boolean;
  reviewDecision: ReviewDecision;
  approvals: number;
  ciStatus: CIStatus;
  mergeable: Mergeable;
  mergeStateStatus: MergeStateStatus;
  /** True when the head branch is behind the base branch. */
  isBehind: boolean;
  unresolvedThreads: number;
  additions: number;
  deletions: number;
  changedFiles: number;
  labels: Label[];
  requestedReviewers: string[];
  /** Logins that have submitted at least one review. */
  reviewers: string[];
  assignees: string[];
  createdAt: string;
  updatedAt: string;
  firstReviewAt: string | null;
  mergedAt: string | null;
  closedAt: string | null;
}

export interface Viewer {
  login: string;
  name: string | null;
  avatarUrl: string | null;
}

export type DataSourceMode = "demo" | "github";

/** Everything the dashboard needs in one payload. */
export interface PullsPayload {
  mode: DataSourceMode;
  viewer: Viewer;
  organisations: Organisation[];
  repositories: Repository[];
  pullRequests: PullRequest[];
  fetchedAt: string;
}
