import { describe, expect, it } from "vitest";
import { computeBlockers, deriveReviewDecision, mergeReadiness, simulateMergeStateStatus, type MergeInputs } from "@/lib/pr/status";

const rules = { requiredApprovals: 1, requiredChecks: ["build"], requireConversationResolution: true, requireUpToDate: true };
const clean: MergeInputs = { state: "OPEN", isDraft: false, mergeable: "MERGEABLE", ciStatus: "SUCCESS", reviewDecision: "APPROVED", approvals: 1, unresolvedThreads: 0, isBehind: false };

describe("merge state simulation", () => {
  it("is CLEAN when every rule passes", () => {
    expect(computeBlockers(clean, rules)).toEqual([]);
    expect(simulateMergeStateStatus(clean, rules)).toBe("CLEAN");
  });

  it.each([
    [{ isDraft: true }, "DRAFT"],
    [{ mergeable: "CONFLICTING" as const }, "DIRTY"],
    [{ mergeable: "UNKNOWN" as const }, "UNKNOWN"],
    [{ ciStatus: "FAILURE" as const }, "BLOCKED"],
    [{ approvals: 0, reviewDecision: "REVIEW_REQUIRED" as const }, "BLOCKED"],
    [{ unresolvedThreads: 2 }, "BLOCKED"],
    [{ isBehind: true }, "BEHIND"],
  ])("%o -> %s", (over, expected) => {
    expect(simulateMergeStateStatus({ ...clean, ...over }, rules)).toBe(expected);
  });

  it("treats failing checks as UNSTABLE when no checks are required", () => {
    expect(simulateMergeStateStatus({ ...clean, ciStatus: "FAILURE" }, { ...rules, requiredChecks: [] })).toBe("UNSTABLE");
  });

  it("blocks while GitHub is still computing mergeability", () => {
    const pr = { ...clean, mergeable: "UNKNOWN" } as const;
    expect(computeBlockers(pr, rules)).toEqual([{ code: "MERGEABILITY_UNKNOWN", message: "GitHub is still computing mergeability" }]);
    expect(simulateMergeStateStatus(pr, rules)).toBe("UNKNOWN");
  });

  it("never reports blockers other than NOT_OPEN for closed PRs", () => {
    expect(computeBlockers({ ...clean, state: "MERGED", isDraft: true }, rules).map((b) => b.code)).toEqual(["NOT_OPEN"]);
  });
});

describe("review decision and readiness", () => {
  it("derives review decision like GitHub", () => {
    expect(deriveReviewDecision(0, false, 0)).toBe("NONE");
    expect(deriveReviewDecision(1, false, 2)).toBe("REVIEW_REQUIRED");
    expect(deriveReviewDecision(2, false, 2)).toBe("APPROVED");
    expect(deriveReviewDecision(2, true, 2)).toBe("CHANGES_REQUESTED");
  });

  it("shows pending-only blocks as PENDING", () => {
    const base = { state: "OPEN" as const, isDraft: false, mergeable: "MERGEABLE" as const, reviewDecision: "APPROVED" as const };
    expect(mergeReadiness({ ...base, mergeStateStatus: "BLOCKED", ciStatus: "PENDING" })).toBe("PENDING");
    expect(mergeReadiness({ ...base, mergeStateStatus: "BLOCKED", ciStatus: "FAILURE" })).toBe("BLOCKED");
    expect(mergeReadiness({ ...base, mergeStateStatus: "UNSTABLE", ciStatus: "FAILURE" })).toBe("READY");
    expect(mergeReadiness({ ...base, state: "MERGED", mergeStateStatus: "CLEAN", ciStatus: "SUCCESS" })).toBe("CLOSED");
  });
});
