// Demo PR details: generated deterministically per PR on first access, then mutated by simulated actions.
// Simulations apply the same eligibility rules as live mode (src/lib/pr/eligibility.ts) and recompute
// the derived review/merge state with the same functions the generator uses.
import { EligibilityError, NotFoundError } from "@/lib/data-source/types";
import { createRng, type DemoDataset } from "@/lib/demo/generator";
import { checkAction, MERGE_METHOD_LABEL } from "@/lib/pr/eligibility";
import { deriveReviewDecision, simulateMergeStateStatus } from "@/lib/pr/status";
import type { Developer, Label, PullRequest, Repository } from "@/types/pr";
import type {
  ActionOutcome, ChangedFile, Check, Comment, Commit, FilesPayload, PullRequestAction, PullRequestDetail, RepoPermission,
  Review, ReviewThread, TimelineEvent, TimelineKind,
} from "@/types/pr-detail";

export const MAX_FILES = 300;
// Demo mode is open to anonymous visitors who share one process-wide store: bound what they can add.
export const DEMO_MAX_BODY = 2_000;
const DEMO_MAX_ENTRIES = 50;
const capped = <T,>(list: T[]) => {
  if (list.length > DEMO_MAX_ENTRIES) list.splice(0, list.length - DEMO_MAX_ENTRIES);
};
const MINUTE = 60_000;

interface DemoExtra {
  body: string;
  headSha: string;
  reviews: Review[];
  comments: Comment[];
  threads: ReviewThread[];
  commits: Commit[];
  checks: Check[];
  timeline: TimelineEvent[];
  files: ChangedFile[];
}

// Keyed by dataset so resetDemoStore() also resets details. Held on globalThis like the store itself:
// server actions and route handlers are separate bundles with separate module instances.
const g = globalThis as unknown as { __prccDemoExtras?: WeakMap<DemoDataset, Map<string, DemoExtra>> };
const extras = (g.__prccDemoExtras ??= new WeakMap());

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Demo permissions: write everywhere except one repo with triage only, so disabled-action explanations are visible. */
export function demoPermission(repo: Repository, viewer: string): RepoPermission {
  if (repo.owner === viewer) return "ADMIN";
  return repo.fullName === "acme-corp/design-system" ? "TRIAGE" : "WRITE";
}

/** The infra repository simulates a merge-queue-protected base branch. */
const demoMergeQueue = (repo: Repository) => repo.fullName === "nimbus-labs/infra";

const FILE_POOLS: Record<string, string[]> = {
  ts: ["src/app/page.tsx", "src/lib/api/client.ts", "src/components/Button.tsx", "src/hooks/useSession.ts", "src/server/routes/auth.ts", "src/lib/utils.ts", "tests/client.test.ts", "src/lib/cache.ts", "src/components/Table.tsx", "src/server/db.ts"],
  py: ["pipeline/ingest.py", "pipeline/transform.py", "pipeline/schemas.py", "tests/test_transform.py", "pipeline/io/kafka.py", "pipeline/config.py"],
  tf: ["modules/vpc/main.tf", "modules/vpc/variables.tf", "envs/prod/main.tf", "envs/staging/main.tf", "modules/rds/outputs.tf"],
  sh: ["install.sh", "bootstrap.sh", "scripts/update.sh", "scripts/backup.sh"],
};

const SNIPPETS: Record<string, string[]> = {
  ts: ["const result = await client.get(`/v1/items?page=${page}`);", "export function retry<T>(fn: () => Promise<T>, attempts = 3) {", "if (!session) throw new Error(\"Unauthenticated\");", "return items.filter((item) => item.enabled);", "import { z } from \"zod\";", "const ttl = 60_000; // one minute", "  setState((prev) => ({ ...prev, loading: false }));", "export const schema = z.object({ id: z.string() });"],
  py: ["def transform(record: dict) -> dict:", "    return {k: v for k, v in record.items() if v is not None}", "logger.info(\"processed %d records\", count)", "from dataclasses import dataclass", "    consumer.commit(asynchronous=False)", "BATCH_SIZE = 500"],
  tf: ["resource \"aws_vpc\" \"main\" {", "  cidr_block = var.cidr_block", "  enable_dns_hostnames = true", "variable \"cidr_block\" {", "  type = string", "}"],
  sh: ["export EDITOR=nvim", "alias gs='git status'", "set -euo pipefail", "echo \"done\""],
};

function langFor(repo: Repository): string {
  if (repo.name === "data-pipeline") return "py";
  if (repo.name === "infra") return "tf";
  if (repo.name === "dotfiles") return "sh";
  return "ts";
}

function generate(store: DemoDataset, pr: PullRequest, repo: Repository): DemoExtra {
  const rng = createRng(hash(pr.id));
  const dev = (login: string): Developer =>
    store.developers.find((d) => d.login === login) ?? { login, name: null, avatarUrl: null, isBot: login.endsWith("[bot]") };
  const created = new Date(pr.createdAt).getTime();
  const updated = new Date(pr.updatedAt).getTime();
  const between = (a: number, b: number) => new Date(a + Math.floor(rng.next() * Math.max(1, b - a))).toISOString();
  const sha = () => Array.from({ length: 40 }, () => "0123456789abcdef"[rng.int(0, 15)]).join("");
  const humans = store.developers.filter((d) => !d.isBot && d.login !== pr.author.login).map((d) => d.login);

  const body = pr.author.isBot
    ? `Bumps the dependency named in the title.\n\n| Change | Notes |\n|---|---|\n| Version bump | See the upstream changelog |\n\n<details><summary>Release notes</summary>\n\n- Bug fixes and performance improvements\n\n</details>\n\nThe bot will resolve conflicts with this PR as long as you don't alter it yourself.`
    : `## Summary\n\n${pr.title}. Existing callers keep their behaviour; the new paths are covered by tests.\n\n## Changes\n\n- ${rng.pick(["Extract", "Introduce", "Simplify"])} the core logic into a small, tested module\n- Update call sites and error handling\n- Add unit tests\n\n## Testing\n\n\`\`\`sh\npnpm test\n\`\`\`\n\nCloses #${rng.int(10, 99)}.`;

  const lang = langFor(repo);
  const pool = FILE_POOLS[lang]!;
  const snippets = SNIPPETS[lang]!;
  const fileCount = Math.min(pr.changedFiles, MAX_FILES);
  const files: ChangedFile[] = Array.from({ length: fileCount }, (_, i) => {
    const base = pool[i % pool.length]!;
    const path = i < pool.length ? base : base.replace(/(\.[a-z]+)$/, `-${Math.floor(i / pool.length)}$1`);
    const additions = Math.floor(pr.additions / fileCount) + (i === 0 ? pr.additions % fileCount : 0);
    const deletions = Math.floor(pr.deletions / fileCount) + (i === 0 ? pr.deletions % fileCount : 0);
    const shownAdd = Math.min(additions, 12);
    const shownDel = Math.min(deletions, 6);
    const start = rng.int(1, 200);
    const lines = [`@@ -${start},${shownDel + 3} +${start},${shownAdd + 3} @@`, ` ${rng.pick(snippets)}`];
    for (let k = 0; k < shownDel; k++) lines.push(`-${rng.pick(snippets)}`);
    for (let k = 0; k < shownAdd; k++) lines.push(`+${rng.pick(snippets)}`);
    lines.push(` ${rng.pick(snippets)}`, ` ${rng.pick(snippets)}`);
    const status: ChangedFile["status"] = deletions === 0 && additions > 0 && rng.chance(0.3) ? "added" : "modified";
    return { path, previousPath: null, status, additions, deletions, patch: lines.join("\n") };
  });

  const commitCount = pr.author.isBot ? 1 : rng.int(1, 6);
  const commits: Commit[] = Array.from({ length: commitCount }, (_, i) => ({
    sha: sha(),
    message: i === 0 ? pr.title : rng.pick(["Address review feedback", "Fix lint", "Add tests", "Rename helper", "Handle empty input"]),
    author: pr.author,
    committedAt: new Date(created + ((updated - created) * i) / commitCount).toISOString(),
  }));

  const reviewEnd = Math.max(created + MINUTE, updated);
  const reviewStart = pr.firstReviewAt ? new Date(pr.firstReviewAt).getTime() : created + 30 * MINUTE;
  // The generator lists approvers first, then the reviewer who requested changes (if any).
  const reviews: Review[] = pr.reviewers
    .map((login, i): Review => {
      const state: Review["state"] = i < pr.approvals ? "APPROVED" : pr.reviewDecision === "CHANGES_REQUESTED" ? "CHANGES_REQUESTED" : "COMMENTED";
      const text =
        state === "APPROVED" ? rng.pick(["", "LGTM", "Looks good, thanks!", "Nice cleanup."])
        : state === "CHANGES_REQUESTED" ? "A couple of things need fixing before this can go in; see the inline comments."
        : "Left a few questions.";
      return { id: `r${i}`, author: dev(login), state, body: text, submittedAt: i === 0 && pr.firstReviewAt ? pr.firstReviewAt : between(reviewStart, reviewEnd) };
    })
    .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));

  const threadAuthors = pr.reviewers.length ? pr.reviewers : humans.slice(0, 2);
  const threadCount = pr.unresolvedThreads + (pr.author.isBot ? 0 : rng.int(0, 2));
  const threads: ReviewThread[] = Array.from({ length: threadCount }, (_, i) => {
    const at = between(reviewStart, reviewEnd);
    const comments: Comment[] = [{
      id: `t${i}c0`,
      author: dev(rng.pick(threadAuthors)),
      body: rng.pick(["Can we add a test for the empty case?", "This could throw if `items` is undefined.", "Nit: naming. `ttl` would be clearer.", "Is this still needed after the refactor?"]),
      createdAt: at,
    }];
    if (rng.chance(0.6)) comments.push({ id: `t${i}c1`, author: pr.author, body: rng.pick(["Good catch, fixed.", "Done.", "I'd prefer to keep it, see the comment above."]), createdAt: at });
    return { id: `t${i}`, path: files[i % Math.max(1, files.length)]?.path ?? "README.md", line: rng.int(5, 180), isResolved: i >= pr.unresolvedThreads, comments };
  });

  const comments: Comment[] = Array.from({ length: pr.author.isBot ? 0 : rng.int(0, 2) }, (_, i) => ({
    id: `c${i}`,
    author: dev(rng.pick(humans)),
    body: rng.pick(["Is this related to the incident last week?", "Thanks for picking this up!", "Could this go into the next release?"]),
    createdAt: between(created, reviewEnd),
  }));

  const required = repo.requiredChecks;
  const failing = pr.ciStatus === "FAILURE" ? required[0] : undefined;
  const pending = pr.ciStatus === "PENDING" ? required[required.length - 1] : undefined;
  const checks: Check[] = required.map((name) => ({
    name,
    required: true,
    url: null,
    state: name === failing ? "FAILURE" : name === pending ? "PENDING" : "SUCCESS",
    summary: name === failing ? "2 tests failed" : name === pending ? "In progress" : "Passed",
  }));
  if (required.length > 0) checks.push({ name: "codecov/patch", required: false, url: null, state: rng.chance(0.8) ? "SUCCESS" : "NEUTRAL", summary: "Coverage report" });

  const timeline: TimelineEvent[] = [];
  const ev = (kind: TimelineKind, actor: string, at: string, detail: string | null = null) => timeline.push({ id: `e${timeline.length}`, kind, actor, at, detail });
  ev("OPENED", pr.author.login, pr.createdAt);
  for (const c of commits) ev("COMMITTED", c.author.login, c.committedAt, c.message);
  for (const r of pr.requestedReviewers) ev("REVIEW_REQUESTED", pr.author.login, between(created, reviewStart), r);
  for (const r of reviews) ev("REVIEWED", r.author.login, r.submittedAt, r.state.toLowerCase().replace("_", " "));
  for (const c of comments) ev("COMMENTED", c.author.login, c.createdAt);
  if (pr.mergedAt) ev("MERGED", pr.reviewers[0] ?? pr.author.login, pr.mergedAt);
  else if (pr.closedAt) ev("CLOSED", pr.author.login, pr.closedAt);
  timeline.sort((a, b) => a.at.localeCompare(b.at));

  return { body, headSha: commits[commits.length - 1]!.sha, reviews, comments, threads, commits, checks, timeline, files };
}

function lookup(store: DemoDataset, prId: string) {
  const pr = store.pullRequests.find((p) => p.id === prId);
  const repo = pr && store.repositories.find((r) => r.fullName === pr.repoFullName);
  if (!pr || !repo) throw new NotFoundError("Pull request");
  let map = extras.get(store);
  if (!map) extras.set(store, (map = new Map()));
  let extra = map.get(prId);
  if (!extra) map.set(prId, (extra = generate(store, pr, repo)));
  return { pr, repo, extra };
}

function allLabels(store: DemoDataset): Label[] {
  const byName = new Map<string, Label>();
  for (const p of store.pullRequests) for (const l of p.labels) byName.set(l.name, l);
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function getDemoDetail(store: DemoDataset, prId: string): PullRequestDetail {
  const { pr, repo, extra } = lookup(store, prId);
  return {
    pr,
    nodeId: null,
    body: extra.body,
    headSha: extra.headSha,
    reviews: extra.reviews,
    comments: extra.comments,
    threads: extra.threads,
    commits: extra.commits,
    commitsTruncated: false,
    checks: extra.checks,
    timeline: extra.timeline,
    viewerPermission: demoPermission(repo, store.viewer.login),
    allowedMergeMethods: repo.allowedMergeMethods,
    viewerCanUpdateBranch: null,
    mergeQueueEnabled: demoMergeQueue(repo),
    requiredApprovals: repo.requiredApprovals,
    requireConversationResolution: repo.requireConversationResolution,
    requireUpToDate: repo.requireUpToDate,
    availableLabels: allLabels(store),
    assignableUsers: store.developers.filter((d) => !d.isBot).map((d) => d.login),
  };
}

export function getDemoFiles(store: DemoDataset, prId: string): FilesPayload {
  const { pr, extra } = lookup(store, prId);
  return { files: extra.files, truncated: pr.changedFiles > extra.files.length };
}

/** Recomputes the PR fields GitHub derives from reviews, threads and branch state. */
function recompute(pr: PullRequest, repo: Repository, extra: DemoExtra) {
  const latest = new Map<string, Review["state"]>();
  for (const r of extra.reviews) if (r.state === "APPROVED" || r.state === "CHANGES_REQUESTED") latest.set(r.author.login, r.state);
  pr.approvals = [...latest.values()].filter((s) => s === "APPROVED").length;
  pr.reviewers = [...new Set(extra.reviews.map((r) => r.author.login))];
  pr.reviewDecision = deriveReviewDecision(pr.approvals, [...latest.values()].includes("CHANGES_REQUESTED"), repo.requiredApprovals);
  pr.unresolvedThreads = extra.threads.filter((t) => !t.isResolved).length;
  pr.firstReviewAt ??= extra.reviews[0]?.submittedAt ?? null;
  pr.mergeStateStatus = pr.state === "OPEN" ? simulateMergeStateStatus(pr, repo) : "CLEAN";
}

/** Executes a simulated action. Throws EligibilityError when GitHub would refuse it. */
export function executeDemoAction(store: DemoDataset, prId: string, action: PullRequestAction): ActionOutcome {
  const viewer = store.viewer.login;
  const verdict = checkAction(getDemoDetail(store, prId), viewer, action);
  if (!verdict.allowed) throw new EligibilityError(verdict.reason);
  if ((action.type === "review" || action.type === "comment") && action.body.length > DEMO_MAX_BODY)
    throw new EligibilityError(`Demo comments are limited to ${DEMO_MAX_BODY.toLocaleString("en")} characters`);
  const { pr, repo, extra } = lookup(store, prId);

  const now = new Date().toISOString();
  const me: Developer = store.developers.find((d) => d.login === viewer) ?? { login: viewer, name: null, avatarUrl: null, isBot: false };
  const ev = (kind: TimelineKind, detail: string | null = null) => extra.timeline.push({ id: crypto.randomUUID(), kind, actor: viewer, at: now, detail });
  let message: string;

  switch (action.type) {
    case "review": {
      const state = action.event === "APPROVE" ? "APPROVED" : action.event === "REQUEST_CHANGES" ? "CHANGES_REQUESTED" : "COMMENTED";
      extra.reviews.push({ id: crypto.randomUUID(), author: me, state, body: action.body, submittedAt: now });
      if (action.body.trim()) pr.commentCount++;
      pr.requestedReviewers = pr.requestedReviewers.filter((r) => r !== viewer);
      ev("REVIEWED", state.toLowerCase().replace("_", " "));
      message = action.event === "APPROVE" ? "Approved" : action.event === "REQUEST_CHANGES" ? "Changes requested" : "Review comment submitted";
      break;
    }
    case "comment":
      extra.comments.push({ id: crypto.randomUUID(), author: me, body: action.body, createdAt: now });
      pr.commentCount++;
      ev("COMMENTED");
      message = "Comment added";
      break;
    case "requestReviewers": {
      const added = action.reviewers.filter((r) => !pr.requestedReviewers.includes(r));
      pr.requestedReviewers = [...pr.requestedReviewers, ...added];
      for (const r of added) ev("REVIEW_REQUESTED", r);
      message = `Review requested from ${action.reviewers.join(", ")}`;
      break;
    }
    case "setAssignees":
      pr.assignees = [...new Set([...pr.assignees.filter((a) => !action.remove.includes(a)), ...action.add])];
      for (const a of action.add) ev("ASSIGNED", a);
      for (const a of action.remove) ev("UNASSIGNED", a);
      message = "Assignees updated";
      break;
    case "setLabels": {
      const known = new Map(allLabels(store).map((l) => [l.name, l]));
      const kept = pr.labels.filter((l) => !action.remove.includes(l.name));
      const added = action.add.filter((n) => !kept.some((l) => l.name === n)).map((n) => known.get(n)!); // eligibility guarantees the label exists
      pr.labels = [...kept, ...added];
      for (const l of added) ev("LABELED", l.name);
      for (const n of action.remove) ev("UNLABELED", n);
      message = "Labels updated";
      break;
    }
    case "convertToDraft":
      pr.isDraft = true;
      ev("CONVERTED_TO_DRAFT");
      message = "Converted to draft";
      break;
    case "markReady":
      pr.isDraft = false;
      ev("READY_FOR_REVIEW");
      message = "Marked ready for review";
      break;
    case "updateBranch": {
      const sha = (hash(now + pr.id).toString(16).padStart(8, "0") + extra.headSha).slice(0, 40);
      extra.commits.push({ sha, message: `Merge branch '${pr.baseRef}' into ${pr.headRef}`, author: me, committedAt: now });
      extra.headSha = sha;
      pr.isBehind = false;
      ev("BRANCH_UPDATED", pr.baseRef);
      message = "Branch updated with the base branch";
      break;
    }
    case "merge":
      Object.assign(pr, { state: "MERGED", mergedAt: now, closedAt: now, isDraft: false });
      ev("MERGED", action.method.toLowerCase());
      message = `Merged: ${MERGE_METHOD_LABEL[action.method].toLowerCase()}`;
      break;
    case "close":
      Object.assign(pr, { state: "CLOSED", closedAt: now });
      ev("CLOSED");
      message = "Pull request closed";
      break;
    case "reopen":
      Object.assign(pr, { state: "OPEN", closedAt: null });
      ev("REOPENED");
      message = "Pull request reopened";
      break;
  }
  capped(extra.reviews);
  capped(extra.comments);
  capped(extra.commits);
  capped(extra.timeline);
  pr.updatedAt = now;
  recompute(pr, repo, extra);
  return { pr, message };
}
