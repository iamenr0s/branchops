// Deterministic demo dataset. Same seed + same `now` => identical output (tests and screenshots stay stable).
import { startOfWeek } from "date-fns";
import { deriveReviewDecision, simulateMergeStateStatus } from "@/lib/pr/status";
import type {
  CIStatus,
  Developer,
  Label,
  Mergeable,
  Organisation,
  PullRequest,
  Repository,
  Viewer,
} from "@/types/pr";

export interface DemoDataset {
  viewer: Viewer;
  developers: Developer[];
  organisations: Organisation[];
  repositories: Repository[];
  pullRequests: PullRequest[];
}

export const DEMO_SEED = 20261125;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** mulberry32: tiny, fast, deterministic PRNG. */
export function createRng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    chance: (p: number) => next() < p,
    pick: <T,>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T,
    sample: <T,>(items: readonly T[], n: number): T[] => {
      const pool = [...items];
      const out: T[] = [];
      while (out.length < n && pool.length > 0) out.push(pool.splice(Math.floor(next() * pool.length), 1)[0] as T);
      return out;
    },
  };
}
type Rng = ReturnType<typeof createRng>;

const VIEWER_LOGIN = "alex-morgan";

const HUMANS: Array<[string, string]> = [
  [VIEWER_LOGIN, "Alex Morgan"],
  ["priya-shah", "Priya Shah"],
  ["jonas-weber", "Jonas Weber"],
  ["mei-chen", "Mei Chen"],
  ["diego-alvarez", "Diego Alvarez"],
  ["sara-lindqvist", "Sara Lindqvist"],
  ["tom-okafor", "Tom Okafor"],
  ["hana-kobayashi", "Hana Kobayashi"],
  ["liam-oconnor", "Liam O'Connor"],
  ["fatima-rahman", "Fatima Rahman"],
  ["noah-fischer", "Noah Fischer"],
  ["chloe-martin", "Chloé Martin"],
];
const DEPENDABOT: Developer = { login: "dependabot[bot]", name: "Dependabot", avatarUrl: null, isBot: true };
const RENOVATE: Developer = { login: "renovate[bot]", name: "Renovate", avatarUrl: null, isBot: true };

const ORGANISATIONS: Organisation[] = [
  { login: "acme-corp", name: "Acme Corp", avatarUrl: null, kind: "ORGANIZATION" },
  { login: "nimbus-labs", name: "Nimbus Labs", avatarUrl: null, kind: "ORGANIZATION" },
  { login: VIEWER_LOGIN, name: "Alex Morgan", avatarUrl: null, kind: "USER" },
];

function repo(
  owner: string,
  name: string,
  opts: Partial<Omit<Repository, "id" | "owner" | "name" | "fullName">>,
): Repository {
  return {
    id: `${owner}/${name}`,
    owner,
    name,
    fullName: `${owner}/${name}`,
    isPrivate: true,
    defaultBranch: "main",
    allowedMergeMethods: ["MERGE", "SQUASH", "REBASE"],
    requiredApprovals: 1,
    requiredChecks: ["build", "test"],
    requireConversationResolution: false,
    requireUpToDate: false,
    included: true,
    favourite: false,
    group: null,
    importance: 1,
    ...opts,
  };
}

const REPOSITORIES: Repository[] = [
  repo("acme-corp", "web-app", {
    favourite: true,
    group: "Product",
    importance: 3,
    requiredApprovals: 2,
    requiredChecks: ["build", "test", "lint"],
    requireConversationResolution: true,
    allowedMergeMethods: ["SQUASH"],
  }),
  repo("acme-corp", "api-gateway", { favourite: true, group: "Product", importance: 2, requireUpToDate: true, allowedMergeMethods: ["MERGE", "SQUASH"] }),
  repo("acme-corp", "design-system", { isPrivate: false, requiredChecks: ["test", "visual-regression"] }),
  repo("nimbus-labs", "data-pipeline", { group: "Platform", requiredChecks: ["ci"], allowedMergeMethods: ["REBASE", "SQUASH"] }),
  repo("nimbus-labs", "infra", {
    group: "Platform",
    requiredApprovals: 2,
    requiredChecks: ["terraform-plan"],
    requireConversationResolution: true,
  }),
  repo(VIEWER_LOGIN, "dotfiles", { isPrivate: false, requiredApprovals: 0, requiredChecks: [] }),
];

const LABELS: Label[] = [
  { name: "bug", color: "d73a4a" },
  { name: "enhancement", color: "a2eeef" },
  { name: "documentation", color: "0075ca" },
  { name: "performance", color: "fbca04" },
  { name: "security", color: "b60205" },
  { name: "refactor", color: "c5def5" },
  { name: "needs-design", color: "d4c5f9" },
  { name: "breaking-change", color: "e99695" },
];
const DEPENDENCY_LABEL: Label = { name: "dependencies", color: "0366d6" };

const SUBJECTS = [
  "checkout flow", "session refresh", "rate limiter", "search indexing", "audit trail", "billing webhooks",
  "dark mode tokens", "pagination cursor", "feature flags", "retry policy", "CSV export", "avatar upload",
  "SSO callback", "query planner", "cache invalidation", "error boundaries", "onboarding wizard",
  "metrics exporter", "Terraform state locking", "Kafka consumer lag", "date picker", "email templates",
];
const VERBS = ["Add", "Fix", "Refactor", "Improve", "Remove legacy", "Harden", "Speed up", "Document", "Migrate"];
const PACKAGES = ["next", "react", "zod", "eslint", "typescript", "vitest", "prisma", "axios", "lodash", "terraform-aws-modules/vpc"];

function slug(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

interface Draft {
  repo: Repository;
  author: Developer;
  title: string;
  headRef: string;
  labels: Label[];
  createdAt: number;
  updatedAt: number;
  state: PullRequest["state"];
  closedAt: number | null;
  mergedAt: number | null;
  isDraft: boolean;
  ciStatus: CIStatus;
  mergeable: Mergeable;
  isBehind: boolean;
  approvers: string[];
  changesRequestedBy: string | null;
  requestedReviewers: string[];
  unresolvedThreads: number;
  firstReviewAt: number | null;
  additions: number;
  deletions: number;
  changedFiles: number;
}

function botPr(rng: Rng, bot: Developer, now: number): Pick<Draft, "author" | "title" | "headRef" | "labels" | "additions" | "deletions" | "changedFiles"> {
  const pkg = rng.pick(PACKAGES);
  const from = `${rng.int(1, 9)}.${rng.int(0, 20)}.${rng.int(0, 9)}`;
  const to = `${rng.int(10, 19)}.${rng.int(0, 9)}.${rng.int(0, 9)}`;
  void now;
  return bot === DEPENDABOT
    ? { author: bot, title: `Bump ${pkg} from ${from} to ${to}`, headRef: `dependabot/npm_and_yarn/${slug(pkg)}-${to}`, labels: [DEPENDENCY_LABEL], additions: rng.int(2, 40), deletions: rng.int(2, 40), changedFiles: rng.int(1, 3) }
    : { author: bot, title: `Update dependency ${pkg} to v${to.split(".")[0]}`, headRef: `renovate/${slug(pkg)}-${to.split(".")[0]}.x`, labels: [DEPENDENCY_LABEL], additions: rng.int(2, 60), deletions: rng.int(2, 60), changedFiles: rng.int(1, 4) };
}

function humanPr(rng: Rng, author: Developer): Pick<Draft, "author" | "title" | "headRef" | "labels" | "additions" | "deletions" | "changedFiles"> {
  const verb = rng.pick(VERBS);
  const subject = rng.pick(SUBJECTS);
  const prefix = verb === "Fix" ? "fix" : verb === "Document" ? "docs" : "feature";
  return {
    author,
    title: `${verb} ${subject}`,
    headRef: `${prefix}/${slug(subject)}-${rng.int(10, 99)}`,
    labels: rng.sample(LABELS, rng.int(0, 2)),
    additions: rng.int(1, 900),
    deletions: rng.int(0, 400),
    changedFiles: rng.int(1, 30),
  };
}

function weighted<T>(rng: Rng, options: Array<[T, number]>): T {
  const total = options.reduce((s, [, w]) => s + w, 0);
  let r = rng.next() * total;
  for (const [value, w] of options) {
    if ((r -= w) < 0) return value;
  }
  return options[options.length - 1]![0];
}

/** Scenario overrides applied to the first open PRs so every required state is always present. */
type Scenario = (d: Draft, viewer: string, nowMs: number) => void;
const ready: Scenario = (d) => {
  Object.assign(d, { isDraft: false, ciStatus: d.repo.requiredChecks.length ? "SUCCESS" : "NONE", mergeable: "MERGEABLE", isBehind: false, unresolvedThreads: 0, changesRequestedBy: null });
  d.approvers = Array.from({ length: Math.max(1, d.repo.requiredApprovals) }, (_, i) => HUMANS[(i + 3) % HUMANS.length]![0]).filter((l) => l !== d.author.login);
  while (d.approvers.length < d.repo.requiredApprovals) d.approvers.push(HUMANS[d.approvers.length + 6]![0]);
};
const SCENARIOS: Scenario[] = [
  ready, ready, ready, ready, ready,
  (d) => { d.mergeable = "CONFLICTING"; },
  (d) => { d.mergeable = "CONFLICTING"; },
  (d) => { d.mergeable = "CONFLICTING"; d.ciStatus = "FAILURE"; },
  (d) => { d.ciStatus = "FAILURE"; d.isDraft = false; },
  (d) => { d.ciStatus = "FAILURE"; d.isDraft = false; },
  (d) => { d.ciStatus = "FAILURE"; },
  (d) => { d.ciStatus = "PENDING"; },
  (d) => { d.ciStatus = "PENDING"; },
  (d) => { d.isDraft = true; },
  (d) => { d.isDraft = true; },
  (d) => { d.isDraft = true; },
  (d, v) => { d.changesRequestedBy = HUMANS.find(([l]) => l !== d.author.login && l !== v)![0]; },
  (d, v) => { d.changesRequestedBy = HUMANS.find(([l]) => l !== d.author.login && l !== v)![0]; },
  (d, _v, now) => { d.updatedAt = now - 21 * DAY; d.createdAt = Math.min(d.createdAt, d.updatedAt - 3 * DAY); },
  (d, _v, now) => { d.updatedAt = now - 30 * DAY; d.createdAt = Math.min(d.createdAt, d.updatedAt - 5 * DAY); },
  (d, _v, now) => { d.updatedAt = now - 18 * DAY; d.createdAt = Math.min(d.createdAt, d.updatedAt - 2 * DAY); },
  (d, _v, now) => { d.updatedAt = now - 40 * DAY; d.createdAt = Math.min(d.createdAt, d.updatedAt - 9 * DAY); },
  (d, v) => { if (d.author.login !== v) d.requestedReviewers = [...new Set([v, ...d.requestedReviewers])]; },
  (d, v) => { if (d.author.login !== v) d.requestedReviewers = [...new Set([v, ...d.requestedReviewers])]; },
  (d, v) => { if (d.author.login !== v) d.requestedReviewers = [...new Set([v, ...d.requestedReviewers])]; },
  (d, v) => { if (d.author.login !== v) d.requestedReviewers = [...new Set([v, ...d.requestedReviewers])]; },
  (d) => { d.isBehind = true; },
  (d) => { d.unresolvedThreads = 3; },
];

export function generateDemoData(now: Date = new Date(), seed: number = DEMO_SEED): DemoDataset {
  const rng = createRng(seed);
  const nowMs = now.getTime();
  const developers: Developer[] = HUMANS.map(([login, name]) => ({ login, name, avatarUrl: null, isBot: false }));
  const others = developers.filter((d) => d.login !== VIEWER_LOGIN);
  const viewerDev = developers[0]!;
  const drafts: Draft[] = [];

  const makeDraft = (open: boolean, index: number): Draft => {
    const repoForPr = index % 11 === 10 ? REPOSITORIES[5]! : REPOSITORIES[index % 5]!;
    const kind = repoForPr.owner === VIEWER_LOGIN ? "viewer" : weighted(rng, [["human", 78], ["viewer", 10], ["dependabot", 7], ["renovate", 5]] as Array<[string, number]>);
    const base =
      kind === "dependabot" ? botPr(rng, DEPENDABOT, nowMs)
      : kind === "renovate" ? botPr(rng, RENOVATE, nowMs)
      : humanPr(rng, kind === "viewer" ? viewerDev : rng.pick(others));
    const createdAt = open ? nowMs - rng.int(1, 45 * 24) * HOUR : nowMs - rng.int(2 * 24, 90 * 24) * HOUR;
    const hasChecks = repoForPr.requiredChecks.length > 0;
    const candidates = developers.filter((d) => d.login !== base.author.login);
    const requestedReviewers = base.author.isBot && !open ? [] : rng.sample(candidates, rng.int(0, 2)).map((d) => d.login);
    const approvers = rng.sample(candidates, weighted(rng, [[0, 40], [1, 40], [2, 20]] as Array<[number, number]>)).map((d) => d.login).filter((l) => !requestedReviewers.includes(l));
    const d: Draft = {
      ...base,
      repo: repoForPr,
      createdAt,
      // Open PRs are mostly active recently; scenarios below create the stale ones.
      updatedAt: open ? Math.max(createdAt, nowMs - rng.int(1, 9 * 24) * HOUR) : Math.min(nowMs, createdAt + rng.int(0, 10 * 24) * HOUR),
      state: "OPEN",
      closedAt: null,
      mergedAt: null,
      isDraft: !base.author.isBot && rng.chance(0.08),
      ciStatus: hasChecks ? weighted(rng, [["SUCCESS", 62], ["FAILURE", 14], ["PENDING", 14], ["NONE", 0]] as Array<[CIStatus, number]>) : "NONE",
      mergeable: weighted(rng, [["MERGEABLE", 88], ["CONFLICTING", 9], ["UNKNOWN", 3]] as Array<[Mergeable, number]>),
      isBehind: rng.chance(0.2),
      approvers,
      changesRequestedBy: rng.chance(0.08) ? (candidates[0]?.login ?? null) : null,
      requestedReviewers,
      unresolvedThreads: weighted(rng, [[0, 60], [1, 20], [2, 12], [4, 8]] as Array<[number, number]>),
      firstReviewAt: null,
    };
    if (!open) {
      const lifetime = rng.int(2, 10 * 24) * HOUR;
      const end = Math.min(nowMs - HOUR, createdAt + lifetime);
      const merged = rng.chance(0.85);
      Object.assign(d, {
        state: merged ? "MERGED" : "CLOSED",
        mergedAt: merged ? end : null,
        closedAt: end,
        updatedAt: end,
        isDraft: false,
        mergeable: "MERGEABLE",
        ciStatus: hasChecks ? (merged ? "SUCCESS" : rng.pick<CIStatus>(["SUCCESS", "FAILURE"])) : "NONE",
        unresolvedThreads: 0,
        changesRequestedBy: merged ? null : d.changesRequestedBy,
      });
      if (merged) while (d.approvers.length < repoForPr.requiredApprovals) d.approvers.push(candidates[d.approvers.length]!.login);
    }
    return d;
  };

  const OPEN_COUNT = 66;
  const HISTORY_COUNT = 150;
  for (let i = 0; i < OPEN_COUNT; i++) {
    const d = makeDraft(true, i);
    SCENARIOS[i]?.(d, VIEWER_LOGIN, nowMs);
    drafts.push(d);
  }
  // Guarantee some PRs merged since the start of this week (Monday).
  const weekStart = startOfWeek(now, { weekStartsOn: 1 }).getTime();
  for (let i = 0; i < HISTORY_COUNT; i++) {
    const d = makeDraft(false, i + 3);
    if (i < 6) {
      const end = weekStart + Math.floor(rng.next() * Math.max(1, nowMs - weekStart));
      Object.assign(d, { state: "MERGED", mergedAt: end, closedAt: end, updatedAt: end, createdAt: Math.min(d.createdAt, end - rng.int(3, 72) * HOUR), ciStatus: d.repo.requiredChecks.length ? "SUCCESS" : "NONE", changesRequestedBy: null });
      while (d.approvers.length < d.repo.requiredApprovals) d.approvers.push(others[d.approvers.length]!.login);
    }
    drafts.push(d);
  }

  // First review: a few hours after creation for anything that has been reviewed.
  for (const d of drafts) {
    const reviewed = d.approvers.length > 0 || d.changesRequestedBy !== null;
    if (reviewed) {
      const limit = (d.mergedAt ?? d.closedAt ?? nowMs) - d.createdAt;
      d.firstReviewAt = d.createdAt + Math.max(HOUR / 4, Math.floor(rng.next() * Math.min(limit, 3 * DAY)));
      d.updatedAt = Math.max(d.updatedAt, Math.min(d.firstReviewAt, nowMs));
    }
  }

  // Number PRs per repository in creation order.
  const counters = new Map<string, number>();
  const ordered = [...drafts].sort((a, b) => a.createdAt - b.createdAt);
  const numbers = new Map<Draft, number>();
  for (const d of ordered) {
    const n = (counters.get(d.repo.id) ?? 100) + 1;
    counters.set(d.repo.id, n);
    numbers.set(d, n);
  }

  const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());
  const pullRequests = drafts.map((d): PullRequest => {
    const approvals = d.approvers.length;
    const reviewDecision = deriveReviewDecision(approvals, d.changesRequestedBy !== null, d.repo.requiredApprovals);
    const inputs = { state: d.state, isDraft: d.isDraft, mergeable: d.mergeable, ciStatus: d.ciStatus, reviewDecision, approvals, unresolvedThreads: d.unresolvedThreads, isBehind: d.isBehind };
    const number = numbers.get(d)!;
    return {
      id: `${d.repo.fullName}#${number}`,
      number,
      title: d.title,
      url: null,
      owner: d.repo.owner,
      repo: d.repo.name,
      repoFullName: d.repo.fullName,
      author: d.author,
      headRef: d.headRef,
      baseRef: d.repo.defaultBranch,
      state: d.state,
      isDraft: d.isDraft,
      reviewDecision,
      approvals,
      ciStatus: d.ciStatus,
      mergeable: d.mergeable,
      mergeStateStatus: d.state === "OPEN" ? simulateMergeStateStatus(inputs, d.repo) : "CLEAN",
      isBehind: d.isBehind,
      unresolvedThreads: d.unresolvedThreads,
      // Derived without the PRNG so existing seeded data stays identical.
      commentCount: d.unresolvedThreads * 2 + approvals,
      additions: d.additions,
      deletions: d.deletions,
      changedFiles: d.changedFiles,
      labels: d.labels,
      requestedReviewers: d.state === "OPEN" ? d.requestedReviewers : [],
      reviewers: [...new Set([...d.approvers, ...(d.changesRequestedBy ? [d.changesRequestedBy] : [])])],
      assignees: d.author.isBot ? [] : [d.author.login],
      createdAt: iso(d.createdAt)!,
      updatedAt: iso(d.updatedAt)!,
      firstReviewAt: iso(d.firstReviewAt),
      mergedAt: iso(d.mergedAt),
      closedAt: iso(d.closedAt),
    };
  });

  return {
    viewer: { login: viewerDev.login, name: viewerDev.name, avatarUrl: null },
    developers: [...developers, DEPENDABOT, RENOVATE],
    organisations: ORGANISATIONS,
    repositories: REPOSITORIES,
    pullRequests,
  };
}
