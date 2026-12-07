import { beforeEach, describe, expect, it } from "vitest";
import { EligibilityError } from "@/lib/data-source/types";
import { DEMO_MAX_BODY, executeDemoAction, getDemoDetail, getDemoFiles, MAX_FILES } from "@/lib/demo/details";
import { generateDemoData, type DemoDataset } from "@/lib/demo/generator";
import { resetDemoStore } from "@/lib/demo/store";
import { mergeBlockers } from "@/lib/pr/eligibility";
import { mergeReadiness } from "@/lib/pr/status";
import type { PullRequest } from "@/types/pr";
import type { PullRequestAction } from "@/types/pr-detail";

const FIXED = new Date("2026-11-25T12:00:00Z");

let store: DemoDataset;
beforeEach(() => {
  store = resetDemoStore();
});

const open = (where: (p: PullRequest) => boolean = () => true) => {
  const pr = store.pullRequests.find((p) => p.state === "OPEN" && p.author.login !== store.viewer.login && where(p));
  if (!pr) throw new Error("no matching demo PR");
  return pr;
};

/**
 * An open data-pipeline PR (WRITE, 1 approval required, no conversation/up-to-date rules) whose only blocker
 * is the missing approval. Mutated before the detail is first generated so reviews/threads follow the PR.
 */
function approvalOnlyPr(): PullRequest {
  const pr = open((p) => p.repoFullName === "nimbus-labs/data-pipeline");
  Object.assign(pr, {
    isDraft: false, mergeable: "MERGEABLE", ciStatus: "SUCCESS", isBehind: false, unresolvedThreads: 0,
    reviewers: [], approvals: 0, reviewDecision: "REVIEW_REQUIRED", mergeStateStatus: "BLOCKED", firstReviewAt: null,
  });
  expect(mergeBlockers(getDemoDetail(store, pr.id))).toEqual(["1 more approving review(s) required"]);
  return pr;
}

const snapshot = (prId: string) => structuredClone(getDemoDetail(store, prId));

function expectRefused(prId: string, action: PullRequestAction, reason: string | RegExp) {
  const before = snapshot(prId);
  let error: unknown;
  try {
    executeDemoAction(store, prId, action);
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(EligibilityError);
  expect((error as Error).message).toMatch(reason);
  expect(getDemoDetail(store, prId)).toEqual(before);
}

describe("demo detail generation", () => {
  it("is deterministic across fresh stores", () => {
    const a = generateDemoData(new Date(FIXED));
    const b = generateDemoData(new Date(FIXED));
    for (const pr of a.pullRequests.slice(0, 10)) {
      expect(getDemoDetail(a, pr.id)).toEqual(getDemoDetail(b, pr.id));
      expect(getDemoFiles(a, pr.id)).toEqual(getDemoFiles(b, pr.id));
    }
  });

  it("is consistent with the PR summary fields", () => {
    const data = generateDemoData(new Date(FIXED));
    for (const pr of data.pullRequests) {
      const d = getDemoDetail(data, pr.id);
      expect(d.threads.filter((t) => !t.isResolved)).toHaveLength(pr.unresolvedThreads);
      const repo = data.repositories.find((r) => r.fullName === pr.repoFullName)!;
      if (pr.ciStatus === "FAILURE" && repo.requiredChecks.length > 0) {
        expect(d.checks.filter((c) => c.required && c.state === "FAILURE")).toHaveLength(1);
      }
      const { files, truncated } = getDemoFiles(data, pr.id);
      expect(files.length).toBeLessThanOrEqual(MAX_FILES);
      expect(truncated).toBe(pr.changedFiles > files.length);
    }
  });

  it("truncates files above the limit", () => {
    const data = generateDemoData(new Date(FIXED));
    const pr = data.pullRequests[0]!;
    pr.changedFiles = MAX_FILES + 50;
    const { files, truncated } = getDemoFiles(data, pr.id);
    expect(files).toHaveLength(MAX_FILES);
    expect(truncated).toBe(true);
  });
});

describe("simulated actions", () => {
  it("approving the only missing approval makes the PR ready, with a timeline event", () => {
    const pr = approvalOnlyPr();
    const events = getDemoDetail(store, pr.id).timeline.length;
    const reviews = getDemoDetail(store, pr.id).reviews.length;
    const out = executeDemoAction(store, pr.id, { type: "review", event: "APPROVE", body: "" });
    expect(out.message).toBe("Approved");
    const d = getDemoDetail(store, pr.id);
    expect(d.reviews).toHaveLength(reviews + 1);
    expect(d.pr.approvals).toBe(1);
    expect(d.pr.reviewDecision).toBe("APPROVED");
    expect(d.pr.mergeStateStatus).toBe("CLEAN");
    expect(mergeReadiness(d.pr)).toBe("READY");
    expect(d.timeline).toHaveLength(events + 1);
    expect(d.timeline.at(-1)).toMatchObject({ kind: "REVIEWED", actor: store.viewer.login });
  });

  it("requesting changes flips reviewDecision to CHANGES_REQUESTED", () => {
    const pr = approvalOnlyPr();
    executeDemoAction(store, pr.id, { type: "review", event: "REQUEST_CHANGES", body: "Please add tests" });
    expect(pr.reviewDecision).toBe("CHANGES_REQUESTED");
    expect(getDemoDetail(store, pr.id).timeline.at(-1)?.kind).toBe("REVIEWED");
  });

  it("merge sets state MERGED and mergedAt", () => {
    const pr = approvalOnlyPr();
    executeDemoAction(store, pr.id, { type: "review", event: "APPROVE", body: "" });
    const out = executeDemoAction(store, pr.id, { type: "merge", method: "SQUASH" });
    expect(out.pr.state).toBe("MERGED");
    expect(out.pr.mergedAt).not.toBeNull();
    expect(getDemoDetail(store, pr.id).timeline.at(-1)).toMatchObject({ kind: "MERGED", detail: "squash" });
  });

  it("close then reopen round-trips", () => {
    const pr = open();
    const events = getDemoDetail(store, pr.id).timeline.length;
    executeDemoAction(store, pr.id, { type: "close" });
    expect(pr.state).toBe("CLOSED");
    expect(pr.closedAt).not.toBeNull();
    executeDemoAction(store, pr.id, { type: "reopen" });
    expect(pr.state).toBe("OPEN");
    expect(pr.closedAt).toBeNull();
    expect(getDemoDetail(store, pr.id).timeline.slice(events).map((e) => e.kind)).toEqual(["CLOSED", "REOPENED"]);
  });

  it("adds and removes labels", () => {
    const pr = open((p) => p.repoFullName !== "acme-corp/design-system");
    const available = getDemoDetail(store, pr.id).availableLabels.map((l) => l.name);
    const toAdd = available.find((n) => !pr.labels.some((l) => l.name === n))!;
    executeDemoAction(store, pr.id, { type: "setLabels", add: [toAdd], remove: [] });
    expect(pr.labels.map((l) => l.name)).toContain(toAdd);
    expect(getDemoDetail(store, pr.id).timeline.at(-1)).toMatchObject({ kind: "LABELED", detail: toAdd });
    executeDemoAction(store, pr.id, { type: "setLabels", add: [], remove: [toAdd] });
    expect(pr.labels.map((l) => l.name)).not.toContain(toAdd);
    expect(getDemoDetail(store, pr.id).timeline.at(-1)).toMatchObject({ kind: "UNLABELED", detail: toAdd });
  });

  it("updateBranch clears isBehind and adds a commit", () => {
    const pr = approvalOnlyPr();
    pr.isBehind = true;
    const before = getDemoDetail(store, pr.id);
    const commits = before.commits.length;
    const head = before.headSha;
    executeDemoAction(store, pr.id, { type: "updateBranch" });
    const d = getDemoDetail(store, pr.id);
    expect(d.pr.isBehind).toBe(false);
    expect(d.commits).toHaveLength(commits + 1);
    expect(d.headSha).not.toBe(head);
    expect(d.headSha).toHaveLength(40);
    expect(d.timeline.at(-1)?.kind).toBe("BRANCH_UPDATED");
  });

  it("assignees, reviewers and draft toggles each add a timeline event", () => {
    const pr = approvalOnlyPr();
    const steps: Array<[PullRequestAction, string]> = [
      [{ type: "setAssignees", add: [store.viewer.login], remove: [] }, "ASSIGNED"],
      [{ type: "requestReviewers", reviewers: [store.developers.find((d) => !d.isBot && d.login !== pr.author.login && !pr.requestedReviewers.includes(d.login))!.login] }, "REVIEW_REQUESTED"],
      [{ type: "convertToDraft" }, "CONVERTED_TO_DRAFT"],
      [{ type: "markReady" }, "READY_FOR_REVIEW"],
      [{ type: "comment", body: "Ping" }, "COMMENTED"],
    ];
    for (const [action, kind] of steps) {
      const n = getDemoDetail(store, pr.id).timeline.length;
      executeDemoAction(store, pr.id, action);
      const t = getDemoDetail(store, pr.id).timeline;
      expect(t).toHaveLength(n + 1);
      expect(t.at(-1)?.kind).toBe(kind);
    }
    expect(pr.assignees).toContain(store.viewer.login);
  });

  it("a comment review counts as a comment, an approval without text does not", () => {
    const pr = approvalOnlyPr();
    const comments = pr.commentCount;
    expect(executeDemoAction(store, pr.id, { type: "review", event: "COMMENT", body: "Why?" }).message).toBe("Review comment submitted");
    const d = getDemoDetail(store, pr.id);
    expect(d.reviews.at(-1)?.state).toBe("COMMENTED");
    expect(d.timeline.at(-1)).toMatchObject({ kind: "REVIEWED", detail: "commented" });
    expect(pr.commentCount).toBe(comments + 1);
    executeDemoAction(store, pr.id, { type: "review", event: "APPROVE", body: "" });
    expect(pr.commentCount).toBe(comments + 1);
  });

  it("unassigning removes the assignee with a timeline event", () => {
    const pr = approvalOnlyPr();
    executeDemoAction(store, pr.id, { type: "setAssignees", add: [store.viewer.login], remove: [] });
    executeDemoAction(store, pr.id, { type: "setAssignees", add: [], remove: [store.viewer.login] });
    expect(pr.assignees).not.toContain(store.viewer.login);
    expect(getDemoDetail(store, pr.id).timeline.at(-1)).toMatchObject({ kind: "UNASSIGNED", detail: store.viewer.login });
  });

  it("keeps only the latest 50 comments and timeline events a visitor adds", () => {
    const pr = approvalOnlyPr();
    for (let i = 0; i < 60; i++) executeDemoAction(store, pr.id, { type: "comment", body: `c${i}` });
    const d = getDemoDetail(store, pr.id);
    expect(d.comments).toHaveLength(50);
    expect(d.comments.at(-1)?.body).toBe("c59");
    expect(d.timeline).toHaveLength(50);
  });

  it("attributes actions to a viewer who is not one of the demo developers", () => {
    const pr = approvalOnlyPr();
    store.developers = store.developers.filter((d) => d.login !== store.viewer.login);
    executeDemoAction(store, pr.id, { type: "comment", body: "Hi" });
    expect(getDemoDetail(store, pr.id).comments.at(-1)?.author).toEqual({ login: store.viewer.login, name: null, avatarUrl: null, isBot: false });
  });
});

describe("ineligible simulated actions", () => {
  it("refuses to merge a PR with failing required checks and changes nothing", () => {
    const pr = open(
      (p) => p.ciStatus === "FAILURE" && !p.isDraft && p.mergeable === "MERGEABLE" && !["nimbus-labs/infra", "acme-corp/design-system", `${store.viewer.login}/dotfiles`].includes(p.repoFullName),
    );
    const method = store.repositories.find((r) => r.fullName === pr.repoFullName)!.allowedMergeMethods[0]!;
    expectRefused(pr.id, { type: "merge", method }, "Required status checks are failing");
  });

  it("refuses any merge in nimbus-labs/infra (merge queue)", () => {
    const pr = open((p) => p.repoFullName === "nimbus-labs/infra");
    for (const method of ["MERGE", "SQUASH", "REBASE"] as const) expectRefused(pr.id, { type: "merge", method }, /merge queue/);
  });

  it("allows labelling but refuses merging in acme-corp/design-system (TRIAGE)", () => {
    const pr = open((p) => p.repoFullName === "acme-corp/design-system");
    expect(getDemoDetail(store, pr.id).viewerPermission).toBe("TRIAGE");
    const label = getDemoDetail(store, pr.id).availableLabels.find((l) => !pr.labels.some((x) => x.name === l.name))!.name;
    executeDemoAction(store, pr.id, { type: "setLabels", add: [label], remove: [] });
    expect(pr.labels.map((l) => l.name)).toContain(label);
    expectRefused(pr.id, { type: "merge", method: "SQUASH" }, "Merging needs write access");
  });

  it("refuses an unknown label", () => {
    const pr = open();
    expectRefused(pr.id, { type: "setLabels", add: ["definitely-not-a-label"], remove: [] }, /does not exist/);
  });

  it("refuses demo comments and reviews over the length limit", () => {
    const pr = approvalOnlyPr();
    const body = "x".repeat(DEMO_MAX_BODY + 1);
    expectRefused(pr.id, { type: "comment", body }, "Demo comments are limited to 2,000 characters");
    expectRefused(pr.id, { type: "review", event: "COMMENT", body }, "Demo comments are limited to 2,000 characters");
  });
});
