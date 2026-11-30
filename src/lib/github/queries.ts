import "server-only";

// Batched GraphQL reads. Repositories are aliased (r0, r1, ...) so one request covers several repos;
// owner/name are always passed as variables, never interpolated.

export const OPEN_PAGE_SIZE = 50;
export const RECENT_CLOSED = 30;
export const REPOS_PER_BATCH = 8;

export const PR_FRAGMENT = `fragment pr on PullRequest {
  number title url state isDraft createdAt updatedAt mergedAt closedAt
  headRefName baseRefName additions deletions changedFiles
  mergeable mergeStateStatus reviewDecision
  author { __typename login avatarUrl }
  labels(first: 10) { nodes { name color } }
  assignees(first: 10) { nodes { login } }
  reviewRequests(first: 10) { nodes { requestedReviewer { __typename ... on User { login } ... on Bot { login } ... on Team { combinedSlug } } } }
  latestOpinionatedReviews(first: 20) { nodes { state author { login } } }
  firstReview: reviews(first: 1) { nodes { submittedAt } }
  commentTotal: comments { totalCount }
  reviewThreads(first: 100) { nodes { isResolved comments { totalCount } } }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
}`;

const REPO_FRAGMENT = `fragment repo on Repository {
  databaseId name nameWithOwner isPrivate owner { login }
  defaultBranchRef { name }
  mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed
}`;

export interface RepoRef {
  owner: string;
  name: string;
}

export function buildBatchQuery(repos: RepoRef[]): { query: string; variables: Record<string, string> } {
  const defs: string[] = [];
  const fields: string[] = [];
  const variables: Record<string, string> = {};
  repos.forEach((r, i) => {
    defs.push(`$o${i}: String!`, `$n${i}: String!`);
    variables[`o${i}`] = r.owner;
    variables[`n${i}`] = r.name;
    fields.push(`r${i}: repository(owner: $o${i}, name: $n${i}) {
    ...repo
    open: pullRequests(states: OPEN, first: ${OPEN_PAGE_SIZE}, orderBy: { field: UPDATED_AT, direction: DESC }) { pageInfo { hasNextPage endCursor } nodes { ...pr } }
    recent: pullRequests(states: [MERGED, CLOSED], first: ${RECENT_CLOSED}, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { ...pr } }
  }`);
  });
  const query = `query PullRequestBatch(${defs.join(", ")}) {
  rateLimit { cost remaining resetAt }
  ${fields.join("\n  ")}
}
${REPO_FRAGMENT}
${PR_FRAGMENT}`;
  return { query, variables };
}

export const OPEN_PAGE_QUERY = `query OpenPullRequestPage($owner: String!, $name: String!, $after: String!) {
  repository(owner: $owner, name: $name) {
    pullRequests(states: OPEN, first: ${OPEN_PAGE_SIZE}, after: $after, orderBy: { field: UPDATED_AT, direction: DESC }) {
      pageInfo { hasNextPage endCursor }
      nodes { ...pr }
    }
  }
}
${PR_FRAGMENT}`;

// ---- Response shapes (only the fields requested above) ----

export interface GqlPullRequest {
  number: number;
  title: string;
  url: string;
  state: "OPEN" | "MERGED" | "CLOSED";
  isDraft: boolean;
  createdAt: string;
  updatedAt: string;
  mergedAt: string | null;
  closedAt: string | null;
  headRefName: string;
  baseRefName: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  mergeable: "MERGEABLE" | "CONFLICTING" | "UNKNOWN";
  mergeStateStatus: string | null;
  reviewDecision: "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED" | null;
  author: { __typename: string; login: string; avatarUrl: string | null } | null;
  labels: { nodes: Array<{ name: string; color: string } | null> } | null;
  assignees: { nodes: Array<{ login: string } | null> } | null;
  reviewRequests: { nodes: Array<{ requestedReviewer: { __typename: string; login?: string; combinedSlug?: string } | null } | null> } | null;
  latestOpinionatedReviews: { nodes: Array<{ state: string; author: { login: string } | null } | null> } | null;
  firstReview: { nodes: Array<{ submittedAt: string | null } | null> } | null;
  commentTotal?: { totalCount: number } | null;
  reviewThreads: { nodes: Array<{ isResolved: boolean; comments?: { totalCount: number } | null } | null> } | null;
  commits: { nodes: Array<{ commit: { statusCheckRollup: { state: string } | null } } | null> } | null;
}

export interface GqlRepository {
  databaseId: number;
  name: string;
  nameWithOwner: string;
  isPrivate: boolean;
  owner: { login: string };
  defaultBranchRef: { name: string } | null;
  mergeCommitAllowed: boolean;
  squashMergeAllowed: boolean;
  rebaseMergeAllowed: boolean;
  open: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: Array<GqlPullRequest | null> };
  recent: { nodes: Array<GqlPullRequest | null> };
}
