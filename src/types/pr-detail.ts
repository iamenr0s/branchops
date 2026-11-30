import type { Developer, Label, MergeMethod, PullRequest } from "@/types/pr";

export type ReviewState = "APPROVED" | "CHANGES_REQUESTED" | "COMMENTED" | "DISMISSED";

export interface Review {
  id: string;
  author: Developer;
  state: ReviewState;
  /** Markdown, untrusted. */
  body: string;
  submittedAt: string;
}

export interface Comment {
  id: string;
  author: Developer;
  /** Markdown, untrusted. */
  body: string;
  createdAt: string;
}

export interface ReviewThread {
  id: string;
  path: string;
  line: number | null;
  isResolved: boolean;
  comments: Comment[];
}

export interface Commit {
  sha: string;
  message: string;
  author: Developer;
  committedAt: string;
}

export type CheckState = "SUCCESS" | "FAILURE" | "PENDING" | "NEUTRAL" | "SKIPPED";

export interface Check {
  name: string;
  state: CheckState;
  required: boolean;
  /** Link to logs/details on the CI provider; null when none exists (demo data). */
  url: string | null;
  summary: string | null;
}

export type TimelineKind =
  | "OPENED" | "COMMITTED" | "REVIEWED" | "COMMENTED" | "REVIEW_REQUESTED" | "ASSIGNED" | "UNASSIGNED" | "LABELED"
  | "UNLABELED" | "CONVERTED_TO_DRAFT" | "READY_FOR_REVIEW" | "BRANCH_UPDATED" | "MERGED" | "CLOSED" | "REOPENED";

export interface TimelineEvent {
  id: string;
  kind: TimelineKind;
  actor: string;
  at: string;
  /** Short plain-text detail, e.g. a label name or review state. */
  detail: string | null;
}

/** What the viewer may do on GitHub for this repository, independent of the PR's merge state. */
export type RepoPermission = "ADMIN" | "MAINTAIN" | "WRITE" | "TRIAGE" | "READ" | "NONE";

export interface PullRequestDetail {
  pr: PullRequest;
  /** GraphQL node id (needed by GraphQL-only mutations); null in demo mode. */
  nodeId: string | null;
  /** Markdown, untrusted. */
  body: string;
  headSha: string;
  reviews: Review[];
  comments: Comment[];
  threads: ReviewThread[];
  commits: Commit[];
  /** True when GitHub returned fewer commits than exist (cap). */
  commitsTruncated: boolean;
  checks: Check[];
  timeline: TimelineEvent[];
  viewerPermission: RepoPermission;
  /** Merge methods enabled in the repository settings. */
  allowedMergeMethods: MergeMethod[];
  /** GitHub's `viewerCanUpdateBranch` (head can be updated from base by this user); null when unknown (demo). */
  viewerCanUpdateBranch: boolean | null;
  /** The base branch has a merge queue enabled: direct merges are not offered (GitHub queues them instead). */
  mergeQueueEnabled: boolean;
  requiredApprovals: number;
  requireConversationResolution: boolean;
  requireUpToDate: boolean;
  /** Repository labels the viewer can apply. */
  availableLabels: Label[];
  /** Users who can be assigned or requested as reviewers. */
  assignableUsers: string[];
}

export type DiffLineKind = "add" | "del" | "context" | "hunk";

export interface ChangedFile {
  path: string;
  previousPath: string | null;
  status: "added" | "removed" | "modified" | "renamed" | "copied" | "changed" | "unchanged";
  additions: number;
  deletions: number;
  /** Unified diff hunk text; null when GitHub omits it (binary or too large). */
  patch: string | null;
}

export interface FilesPayload {
  files: ChangedFile[];
  /** More files exist than were loaded (size limit). */
  truncated: boolean;
}

/** Every write the detail panel (and Phase 4 bulk operations) can perform. */
export type PullRequestAction =
  | { type: "review"; event: "APPROVE" | "REQUEST_CHANGES" | "COMMENT"; body: string }
  | { type: "comment"; body: string }
  | { type: "requestReviewers"; reviewers: string[] }
  | { type: "setAssignees"; add: string[]; remove: string[] }
  | { type: "setLabels"; add: string[]; remove: string[] }
  | { type: "convertToDraft" }
  | { type: "markReady" }
  | { type: "updateBranch" }
  | { type: "merge"; method: MergeMethod }
  | { type: "close" }
  | { type: "reopen" };

export type ActionType = PullRequestAction["type"];

export interface ActionOutcome {
  pr: PullRequest;
  /** Shown in the toast, e.g. "Merged with squash" or "Branch update started". */
  message: string;
}
