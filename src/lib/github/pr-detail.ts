import "server-only";
import { mapAuthor, mapPullRequest } from "@/lib/github/mapper";
import { PR_FRAGMENT, type GqlPullRequest } from "@/lib/github/queries";
import type { MergeMethod } from "@/types/pr";
import type {
  ChangedFile, Check, CheckState, Comment, PullRequestDetail, RepoPermission, Review, TimelineEvent, TimelineKind,
} from "@/types/pr-detail";

// One GraphQL request for the whole detail panel (files load separately via REST, lazily).
// Field names verified in docs/GITHUB_API_LIMITATIONS.md ("PR detail panel reads (Phase 3)").
export const COMMITS_SHOWN = 100;

export const PR_DETAIL_QUERY = `query PullRequestDetail($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    viewerPermission
    mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed
    labels(first: 100, orderBy: { field: NAME, direction: ASC }) { nodes { name color } }
    assignableUsers(first: 100) { nodes { login } }
    pullRequest(number: $number) {
      ...pr
      id body headRefOid isMergeQueueEnabled viewerCanUpdateBranch
      reviews(last: 50) { nodes { id state body submittedAt author { __typename login avatarUrl } } }
      comments(last: 50) { nodes { id body createdAt author { __typename login avatarUrl } } }
      threads: reviewThreads(first: 50) { nodes { id path line isResolved comments(first: 20) { nodes { id body createdAt author { __typename login avatarUrl } } } } }
      history: commits(last: ${COMMITS_SHOWN}) { totalCount nodes { commit { oid messageHeadline committedDate author { name user { login avatarUrl } } } } }
      checksCommit: commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes {
        __typename
        ... on CheckRun { name status conclusion detailsUrl title isRequired(pullRequestNumber: $number) }
        ... on StatusContext { context state targetUrl description isRequired(pullRequestNumber: $number) }
      } } } } } }
      timelineItems(last: 100, itemTypes: [REVIEW_REQUESTED_EVENT, ASSIGNED_EVENT, UNASSIGNED_EVENT, LABELED_EVENT, UNLABELED_EVENT, CONVERT_TO_DRAFT_EVENT, READY_FOR_REVIEW_EVENT, MERGED_EVENT, CLOSED_EVENT, REOPENED_EVENT]) {
        nodes {
          __typename
          ... on ReviewRequestedEvent { createdAt actor { login } requestedReviewer { __typename ... on User { login } ... on Team { name } ... on Bot { login } } }
          ... on AssignedEvent { createdAt actor { login } assignee { __typename ... on User { login } ... on Bot { login } } }
          ... on UnassignedEvent { createdAt actor { login } assignee { __typename ... on User { login } ... on Bot { login } } }
          ... on LabeledEvent { createdAt actor { login } label { name } }
          ... on UnlabeledEvent { createdAt actor { login } label { name } }
          ... on ConvertToDraftEvent { createdAt actor { login } }
          ... on ReadyForReviewEvent { createdAt actor { login } }
          ... on MergedEvent { createdAt actor { login } }
          ... on ClosedEvent { createdAt actor { login } }
          ... on ReopenedEvent { createdAt actor { login } }
        }
      }
    }
  }
}
${PR_FRAGMENT}`;

type GqlAuthor = GqlPullRequest["author"];
type Nodes<T> = { nodes: Array<T | null> | null } | null;
interface GqlComment { id: string; body: string; createdAt: string; author: GqlAuthor }
type GqlContext =
  | { __typename: "CheckRun"; name: string; status: string; conclusion: string | null; detailsUrl: string | null; title: string | null; isRequired: boolean }
  | { __typename: "StatusContext"; context: string; state: string; targetUrl: string | null; description: string | null; isRequired: boolean };
interface GqlTimelineItem {
  __typename: string;
  createdAt?: string;
  actor?: { login: string } | null;
  requestedReviewer?: { __typename: string; login?: string; name?: string } | null;
  assignee?: { __typename: string; login?: string } | null;
  label?: { name: string };
}

export interface GqlDetailPullRequest extends GqlPullRequest {
  id: string;
  body: string;
  headRefOid: string;
  isMergeQueueEnabled: boolean;
  viewerCanUpdateBranch: boolean;
  reviews: Nodes<{ id: string; state: string; body: string; submittedAt: string | null; author: GqlAuthor }>;
  comments: Nodes<GqlComment>;
  threads: Nodes<{ id: string; path: string; line: number | null; isResolved: boolean; comments: Nodes<GqlComment> }>;
  history: { totalCount: number; nodes: Array<{ commit: { oid: string; messageHeadline: string; committedDate: string; author: { name: string | null; user: { login: string; avatarUrl: string } | null } | null } } | null> | null };
  checksCommit: Nodes<{ commit: { statusCheckRollup: { contexts: Nodes<GqlContext> } | null } }>;
  timelineItems: Nodes<GqlTimelineItem>;
}

export interface GqlDetailResponse {
  repository: {
    viewerPermission: RepoPermission | null;
    mergeCommitAllowed: boolean;
    squashMergeAllowed: boolean;
    rebaseMergeAllowed: boolean;
    labels: Nodes<{ name: string; color: string }>;
    assignableUsers: Nodes<{ login: string }>;
    pullRequest: GqlDetailPullRequest | null;
  } | null;
}

const compact = <T,>(n: Nodes<T> | undefined): T[] => (n?.nodes ?? []).filter((x): x is T => x !== null);

function checkState(c: GqlContext): CheckState {
  if (c.__typename === "StatusContext") {
    return c.state === "SUCCESS" ? "SUCCESS" : c.state === "FAILURE" || c.state === "ERROR" ? "FAILURE" : "PENDING";
  }
  if (c.status !== "COMPLETED") return "PENDING";
  switch (c.conclusion) {
    case "SUCCESS":
      return "SUCCESS";
    case "NEUTRAL":
      return "NEUTRAL";
    case "SKIPPED":
      return "SKIPPED";
    default:
      return "FAILURE"; // FAILURE, TIMED_OUT, CANCELLED, ACTION_REQUIRED, STARTUP_FAILURE, STALE
  }
}

const TIMELINE_KIND: Record<string, TimelineKind> = {
  ReviewRequestedEvent: "REVIEW_REQUESTED",
  AssignedEvent: "ASSIGNED",
  UnassignedEvent: "UNASSIGNED",
  LabeledEvent: "LABELED",
  UnlabeledEvent: "UNLABELED",
  ConvertToDraftEvent: "CONVERTED_TO_DRAFT",
  ReadyForReviewEvent: "READY_FOR_REVIEW",
  MergedEvent: "MERGED",
  ClosedEvent: "CLOSED",
  ReopenedEvent: "REOPENED",
};

const mapComment = (c: GqlComment): Comment => ({ id: c.id, author: mapAuthor(c.author), body: c.body, createdAt: c.createdAt });

export function mapPullRequestDetail(res: GqlDetailResponse, owner: string, name: string): PullRequestDetail | null {
  const repo = res.repository;
  const node = repo?.pullRequest;
  if (!repo || !node) return null;
  const pr = mapPullRequest(node, { owner, name });

  const reviews: Review[] = compact(node.reviews)
    .filter((r) => r.submittedAt && r.state !== "PENDING")
    .map((r) => ({ id: r.id, author: mapAuthor(r.author), state: (["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(r.state) ? r.state : "COMMENTED") as Review["state"], body: r.body, submittedAt: r.submittedAt! }));
  const comments = compact(node.comments).map(mapComment);
  const commits = compact(node.history).map(({ commit: c }) => ({
    sha: c.oid,
    message: c.messageHeadline,
    committedAt: c.committedDate,
    author: c.author?.user ? { login: c.author.user.login, name: c.author.name, avatarUrl: c.author.user.avatarUrl, isBot: false } : { login: c.author?.name ?? "unknown", name: c.author?.name ?? null, avatarUrl: null, isBot: false },
  }));
  const contexts = compact(compact(node.checksCommit)[0]?.commit.statusCheckRollup?.contexts);
  const checks: Check[] = contexts.map((c) =>
    c.__typename === "CheckRun"
      ? { name: c.name, state: checkState(c), required: c.isRequired, url: c.detailsUrl, summary: c.title }
      : { name: c.context, state: checkState(c), required: c.isRequired, url: c.targetUrl, summary: c.description },
  );

  const timeline: TimelineEvent[] = [];
  const push = (kind: TimelineKind, actor: string | undefined, at: string, detail: string | null = null) =>
    timeline.push({ id: `e${timeline.length}`, kind, actor: actor ?? "ghost", at, detail });
  push("OPENED", pr.author.login, pr.createdAt);
  for (const c of commits) push("COMMITTED", c.author.login, c.committedAt, c.message);
  for (const r of reviews) push("REVIEWED", r.author.login, r.submittedAt, r.state.toLowerCase().replace("_", " "));
  for (const c of comments) push("COMMENTED", c.author.login, c.createdAt);
  for (const item of compact(node.timelineItems)) {
    const kind = TIMELINE_KIND[item.__typename];
    if (!kind || !item.createdAt) continue;
    const detail = item.label?.name ?? item.assignee?.login ?? item.requestedReviewer?.login ?? item.requestedReviewer?.name ?? null;
    push(kind, item.actor?.login, item.createdAt, detail);
  }
  timeline.sort((a, b) => a.at.localeCompare(b.at));

  const methods: MergeMethod[] = [];
  if (repo.mergeCommitAllowed) methods.push("MERGE");
  if (repo.squashMergeAllowed) methods.push("SQUASH");
  if (repo.rebaseMergeAllowed) methods.push("REBASE");

  return {
    pr,
    nodeId: node.id,
    body: node.body,
    headSha: node.headRefOid,
    reviews,
    comments,
    threads: compact(node.threads).map((t) => ({ id: t.id, path: t.path, line: t.line, isResolved: t.isResolved, comments: compact(t.comments).map(mapComment) })),
    commits,
    commitsTruncated: node.history.totalCount > commits.length,
    checks,
    timeline,
    // null only for app-installation auth; reads here use the user's token.
    viewerPermission: repo.viewerPermission ?? "NONE",
    allowedMergeMethods: methods,
    viewerCanUpdateBranch: node.viewerCanUpdateBranch,
    mergeQueueEnabled: node.isMergeQueueEnabled,
    // Classic protection settings need Administration read (avoided, ADR-018); GitHub's mergeStateStatus
    // and reviewDecision carry their effect, and required checks come from `isRequired`.
    requiredApprovals: 0,
    requireConversationResolution: false,
    requireUpToDate: false,
    availableLabels: compact(repo.labels),
    assignableUsers: compact(repo.assignableUsers).map((u) => u.login),
  };
}

// ---- Files (REST) ----

export const MAX_FILES = 300;
/** Patches above this size are dropped (shown as "view on GitHub") to keep payloads and rendering bounded. */
export const MAX_PATCH_BYTES = 100_000;

export interface RestFile {
  filename: string;
  previous_filename?: string;
  status: string;
  additions: number;
  deletions: number;
  patch?: string;
}

const FILE_STATUSES = new Set<ChangedFile["status"]>(["added", "removed", "modified", "renamed", "copied", "changed", "unchanged"]);

export function mapFile(f: RestFile): ChangedFile {
  return {
    path: f.filename,
    previousPath: f.previous_filename ?? null,
    status: FILE_STATUSES.has(f.status as ChangedFile["status"]) ? (f.status as ChangedFile["status"]) : "changed",
    additions: f.additions,
    deletions: f.deletions,
    patch: f.patch && f.patch.length <= MAX_PATCH_BYTES ? f.patch : null,
  };
}
