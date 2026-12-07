import { describe, expect, it } from "vitest";
import { checkAction, mergeBlockers } from "@/lib/pr/eligibility";
import type { PullRequestAction, RepoPermission } from "@/types/pr-detail";
import { AUTHOR, detailFixture, VIEWER } from "../fixtures/detail";

const as = (perm: RepoPermission, over: Parameters<typeof detailFixture>[0] = {}) => detailFixture({ viewerPermission: perm, ...over });
const allowed = (perm: RepoPermission, action: PullRequestAction, over: Parameters<typeof detailFixture>[0] = {}, viewer = VIEWER) =>
  checkAction(as(perm, over), viewer, action).allowed;
const reason = (d: ReturnType<typeof detailFixture>, action: PullRequestAction, viewer = VIEWER) => {
  const v = checkAction(d, viewer, action);
  return v.allowed ? null : v.reason;
};

const approve: PullRequestAction = { type: "review", event: "APPROVE", body: "" };
const comment: PullRequestAction = { type: "comment", body: "hi" };
const label: PullRequestAction = { type: "setLabels", add: ["enhancement"], remove: [] };
const assign: PullRequestAction = { type: "setAssignees", add: ["bob"], remove: [] };
const request: PullRequestAction = { type: "requestReviewers", reviewers: ["bob"] };
const merge: PullRequestAction = { type: "merge", method: "SQUASH" };
const close: PullRequestAction = { type: "close" };
const behind = { pr: { isBehind: true, mergeStateStatus: "BEHIND" as const } };

describe("checkAction permissions", () => {
  it("NONE denies everything", () => {
    const actions: PullRequestAction[] = [approve, comment, label, assign, request, merge, close, { type: "reopen" }, { type: "convertToDraft" }, { type: "updateBranch" }];
    for (const a of actions) expect(reason(as("NONE", behind), a)).toBe("You do not have access to this repository");
    // Even the author has no access without a permission.
    expect(allowed("NONE", close, {}, AUTHOR)).toBe(false);
  });

  it("READ can review and comment but not label, assign, request, merge or update", () => {
    expect(allowed("READ", approve)).toBe(true);
    expect(allowed("READ", comment)).toBe(true);
    for (const a of [label, assign, request, merge, { type: "updateBranch" } as const, close]) expect(allowed("READ", a, behind)).toBe(false);
  });

  it("TRIAGE can label, assign, request and close but not merge or update the branch", () => {
    for (const a of [label, assign, request, close]) expect(allowed("TRIAGE", a)).toBe(true);
    expect(reason(as("TRIAGE"), merge)).toBe("Merging needs write access");
    expect(allowed("TRIAGE", { type: "updateBranch" }, behind)).toBe(false);
    expect(allowed("TRIAGE", { type: "convertToDraft" })).toBe(false);
  });

  it("WRITE and above can merge", () => {
    for (const p of ["WRITE", "MAINTAIN", "ADMIN"] as const) expect(allowed(p, merge)).toBe(true);
  });
});

describe("own pull request", () => {
  it("denies approve and request changes but allows a comment review", () => {
    expect(allowed("WRITE", approve, {}, AUTHOR)).toBe(false);
    expect(allowed("WRITE", { type: "review", event: "REQUEST_CHANGES", body: "x" }, {}, AUTHOR)).toBe(false);
    expect(allowed("WRITE", { type: "review", event: "COMMENT", body: "x" }, {}, AUTHOR)).toBe(true);
  });

  it("is case-insensitive about who the author is", () => {
    expect(allowed("WRITE", approve, {}, AUTHOR.toUpperCase())).toBe(false);
  });

  it("lets the author close, reopen and convert to draft with READ", () => {
    expect(allowed("READ", close, {}, AUTHOR)).toBe(true);
    expect(allowed("READ", { type: "reopen" }, { pr: { state: "CLOSED" } }, AUTHOR)).toBe(true);
    expect(allowed("READ", { type: "convertToDraft" }, {}, AUTHOR)).toBe(true);
    expect(allowed("READ", { type: "markReady" }, { pr: { isDraft: true } }, AUTHOR)).toBe(true);
    // ...while a non-author with READ cannot.
    expect(allowed("READ", { type: "reopen" }, { pr: { state: "CLOSED" } })).toBe(false);
    expect(allowed("READ", { type: "convertToDraft" })).toBe(false);
  });
});

describe("review bodies", () => {
  it("REQUEST_CHANGES and COMMENT need a non-blank body; APPROVE does not", () => {
    expect(reason(as("WRITE"), { type: "review", event: "REQUEST_CHANGES", body: "  \n" })).toBe("A comment is required");
    expect(reason(as("WRITE"), { type: "review", event: "COMMENT", body: "" })).toBe("A comment is required");
    expect(allowed("WRITE", { type: "review", event: "REQUEST_CHANGES", body: "fix it" })).toBe(true);
    expect(allowed("WRITE", { type: "review", event: "APPROVE", body: "   " })).toBe(true);
  });

  it("a plain comment needs a body", () => {
    expect(allowed("WRITE", { type: "comment", body: " " })).toBe(false);
  });

  it("closed PRs cannot be reviewed", () => {
    expect(allowed("WRITE", approve, { pr: { state: "CLOSED" } })).toBe(false);
  });
});

describe("reviewers, labels and assignees", () => {
  it("denies requesting the author as reviewer, case-insensitively", () => {
    expect(reason(as("WRITE"), { type: "requestReviewers", reviewers: ["bob", "ALICE"] })).toBe("The author cannot be requested as a reviewer");
  });

  it("denies an empty reviewer list", () => {
    expect(allowed("WRITE", { type: "requestReviewers", reviewers: [] })).toBe(false);
  });

  it("denies labels that are not in availableLabels", () => {
    expect(reason(as("WRITE"), { type: "setLabels", add: ["bug", "nope"], remove: [] })).toBe('Label "nope" does not exist in this repository');
    // Removals must name a label on the PR or in the repository (stops path tricks like "." or "..").
    expect(reason(as("WRITE"), { type: "setLabels", add: [], remove: ["legacy"] })).toBe('Label "legacy" is not on this pull request');
    expect(allowed("WRITE", { type: "setLabels", add: [], remove: ["bug"] })).toBe(true);
  });

  it("denies more than 10 assignees", () => {
    const add = Array.from({ length: 11 }, (_, i) => `u${i}`);
    expect(allowed("WRITE", { type: "setAssignees", add, remove: [] })).toBe(false);
    expect(allowed("WRITE", { type: "setAssignees", add: add.slice(0, 10), remove: [] })).toBe(true);
  });

  it("denies an empty add/remove", () => {
    expect(reason(as("WRITE"), { type: "setLabels", add: [], remove: [] })).toBe("Nothing to change");
    expect(reason(as("WRITE"), { type: "setAssignees", add: [], remove: [] })).toBe("Nothing to change");
  });
});

describe("draft toggles", () => {
  it("convertToDraft needs a non-draft and markReady needs a draft", () => {
    expect(allowed("WRITE", { type: "convertToDraft" })).toBe(true);
    expect(reason(as("WRITE", { pr: { isDraft: true } }), { type: "convertToDraft" })).toBe("Already a draft");
    expect(reason(as("WRITE"), { type: "markReady" })).toBe("Already ready for review");
    expect(allowed("WRITE", { type: "markReady" }, { pr: { isDraft: true } })).toBe(true);
  });

  it("markReady needs an open pull request and, for non-authors, write access", () => {
    expect(reason(as("WRITE", { pr: { isDraft: true, state: "CLOSED" } }), { type: "markReady" })).toBe("Only open pull requests can be marked ready");
    expect(reason(as("TRIAGE", { pr: { isDraft: true } }), { type: "markReady" })).toBe("Only the author or users with write access can mark it ready");
  });
});

describe("updateBranch", () => {
  const update: PullRequestAction = { type: "updateBranch" };

  it("viewerCanUpdateBranch false denies even when behind", () => {
    expect(allowed("WRITE", update, { ...behind, viewerCanUpdateBranch: false })).toBe(false);
  });

  it("viewerCanUpdateBranch true allows", () => {
    expect(allowed("WRITE", update, { viewerCanUpdateBranch: true })).toBe(true);
  });

  it("null falls back to isBehind or BEHIND", () => {
    expect(allowed("WRITE", update)).toBe(false);
    expect(allowed("WRITE", update, { pr: { isBehind: true } })).toBe(true);
    expect(allowed("WRITE", update, { pr: { mergeStateStatus: "BEHIND" } })).toBe(true);
  });

  it("CONFLICTING denies", () => {
    expect(reason(as("WRITE", { viewerCanUpdateBranch: true, pr: { mergeable: "CONFLICTING", isBehind: true } }), update)).toBe(
      "Conflicts must be resolved locally before updating",
    );
  });
});

describe("merge", () => {
  it("is allowed when CLEAN with all requirements met", () => {
    const d = as("WRITE");
    expect(mergeBlockers(d)).toEqual([]);
    expect(checkAction(d, VIEWER, merge)).toEqual({ allowed: true });
  });

  it("is denied for a closed PR", () => {
    expect(reason(as("WRITE", { pr: { state: "CLOSED" } }), merge)).toBe("Only open pull requests can be merged");
  });

  it("is denied when the base branch has a merge queue", () => {
    expect(reason(as("ADMIN", { mergeQueueEnabled: true }), merge)).toMatch(/merge queue/);
  });

  it("is denied for a disallowed method", () => {
    expect(reason(as("WRITE", { allowedMergeMethods: ["MERGE"] }), merge)).toBe("Squash and merge is disabled for this repository");
  });

  it("is denied when a required check is failing", () => {
    const d = as("WRITE", {
      pr: { ciStatus: "FAILURE", mergeStateStatus: "BLOCKED" },
      checks: [{ name: "build", state: "FAILURE", required: true, url: null, summary: null }],
    });
    expect(mergeBlockers(d)).toContain("Required status checks are failing");
    expect(reason(d, merge)).toBe("Required status checks are failing");
  });

  it("is denied when approvals are missing", () => {
    const d = as("WRITE", { requiredApprovals: 2, pr: { approvals: 1, reviewDecision: "REVIEW_REQUIRED", mergeStateStatus: "BLOCKED" } });
    expect(reason(d, merge)).toBe("1 more approving review(s) required");
  });

  it("uses a generic reason when GitHub says BLOCKED but no known rule explains it", () => {
    const d = as("WRITE", { requiredApprovals: 0, pr: { mergeStateStatus: "BLOCKED" } });
    expect(mergeBlockers(d)).toEqual(["Branch protection requirements are not met"]);
    expect(reason(d, merge)).toBe("Branch protection requirements are not met");
  });

  it("lists every blocker in display order", () => {
    const d = as("WRITE", { pr: { isDraft: true, mergeable: "CONFLICTING", unresolvedThreads: 2, mergeStateStatus: "DIRTY" } });
    expect(mergeBlockers(d)).toEqual(["Pull request is a draft", "Merge conflicts with the base branch", "2 unresolved conversation(s)"]);
  });

  // Regression: the PR-wide ciStatus rollup is FAILURE/PENDING when *any* check is; only required checks block.
  it("is allowed when UNSTABLE because only a non-required check fails", () => {
    const d = as("WRITE", {
      pr: { ciStatus: "FAILURE", mergeStateStatus: "UNSTABLE" },
      checks: [
        { name: "build", state: "SUCCESS", required: true, url: null, summary: null },
        { name: "lint", state: "FAILURE", required: false, url: null, summary: null },
      ],
    });
    expect(checkAction(d, VIEWER, merge)).toEqual({ allowed: true });
  });

  it("is not blocked by a pending non-required check", () => {
    const d = as("WRITE", {
      pr: { ciStatus: "PENDING", mergeStateStatus: "CLEAN" },
      checks: [
        { name: "build", state: "SUCCESS", required: true, url: null, summary: null },
        { name: "coverage", state: "PENDING", required: false, url: null, summary: null },
      ],
    });
    expect(checkAction(d, VIEWER, merge)).toEqual({ allowed: true });
  });

  it("is blocked when a required check fails even if the rollup is not FAILURE", () => {
    const d = as("WRITE", {
      pr: { ciStatus: "SUCCESS", mergeStateStatus: "BLOCKED" },
      checks: [{ name: "build", state: "FAILURE", required: true, url: null, summary: null }],
    });
    expect(checkAction(d, VIEWER, merge)).toEqual({ allowed: false, reason: "Required status checks are failing" });
  });

  it("is allowed when UNSTABLE and no checks are required", () => {
    const d = as("WRITE", {
      pr: { ciStatus: "FAILURE", mergeStateStatus: "UNSTABLE" },
      checks: [{ name: "lint", state: "FAILURE", required: false, url: null, summary: null }],
    });
    expect(checkAction(d, VIEWER, merge)).toEqual({ allowed: true });
  });
});

describe("close and reopen", () => {
  it("reopen is denied when MERGED or already OPEN", () => {
    expect(reason(as("ADMIN", { pr: { state: "MERGED" } }), { type: "reopen" })).toBe("Merged pull requests cannot be reopened");
    expect(reason(as("ADMIN"), { type: "reopen" })).toBe("Pull request is already open");
    expect(allowed("TRIAGE", { type: "reopen" }, { pr: { state: "CLOSED" } })).toBe(true);
  });

  it("close is denied when not open", () => {
    expect(allowed("ADMIN", close, { pr: { state: "CLOSED" } })).toBe(false);
  });
});
