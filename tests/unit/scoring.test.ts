import { describe, expect, it } from "vitest";
import { categorise, DEFAULT_SCORING_RULES, priorityScore } from "@/lib/scoring/score";
import type { PullRequest } from "@/types/pr";
import { AUTHOR, prFixture, VIEWER } from "../fixtures/detail";

// prFixture: created 2026-11-01, updated 2026-11-20, approved, green, CLEAN.
const NOW = new Date("2026-11-21T10:00:00Z");
const R = DEFAULT_SCORING_RULES;
const score = (over: Partial<PullRequest> = {}, importance = 1, rules = R, viewer = VIEWER) => priorityScore(prFixture(over), viewer, NOW, importance, rules);
const points = (over: Partial<PullRequest>, label: string | RegExp) => score(over).parts.find((p) => (typeof label === "string" ? p.label === label : label.test(p.label)))?.points;

describe("priorityScore", () => {
  it("scores closed and merged PRs 0", () => {
    expect(score({ state: "CLOSED" })).toEqual({ score: 0, parts: [], multiplier: 1 });
    expect(score({ state: "MERGED" }).score).toBe(0);
  });

  it("sums the factors of a ready, approved PR", () => {
    const s = score();
    expect(s.parts).toEqual([
      { label: "Open 20 days", points: 20 },
      { label: "Approved", points: R.approved },
      { label: "Ready to merge", points: R.readyToMerge },
    ]);
    expect(s.score).toBe(20 + R.approved + R.readyToMerge);
    expect(s.multiplier).toBe(1);
  });

  it("adds each configured factor", () => {
    expect(points({ requestedReviewers: [VIEWER] }, "Your review is requested")).toBe(R.reviewRequestedFromMe);
    expect(points({ reviewDecision: "CHANGES_REQUESTED" }, "Changes requested")).toBe(R.changesRequested);
    expect(points({ reviewDecision: "REVIEW_REQUIRED" }, "Awaiting review")).toBe(R.awaitingReview);
    expect(points({ ciStatus: "FAILURE" }, "CI failing")).toBe(R.ciFailing);
    expect(points({ ciStatus: "PENDING" }, "CI running")).toBe(R.ciPending);
    expect(points({ unresolvedThreads: 1 }, "1 unresolved conversation")).toBe(R.perUnresolvedConversation);
    expect(points({ mergeable: "CONFLICTING", mergeStateStatus: "DIRTY" }, "Merge conflicts")).toBe(R.conflicts);
    expect(points({ isDraft: true }, "Draft")).toBe(R.draft);
  });

  it("does not count ready to merge when blocked", () => {
    expect(points({ mergeStateStatus: "BLOCKED", reviewDecision: "REVIEW_REQUIRED" }, "Ready to merge")).toBeUndefined();
  });

  it("matches the viewer case-insensitively", () => {
    expect(points({ requestedReviewers: [VIEWER.toUpperCase()] }, "Your review is requested")).toBe(R.reviewRequestedFromMe);
  });

  it("caps age at ageCapDays and never goes negative", () => {
    expect(points({ createdAt: "2025-01-01T00:00:00Z" }, /^Open/)).toBe(R.ageCapDays * R.agePerDay);
    expect(score({ createdAt: "2026-11-25T00:00:00Z" }).parts.some((p) => p.label.startsWith("Open"))).toBe(false);
    expect(points({ createdAt: "2026-11-20T10:00:00Z" }, "Open 1 day")).toBe(1);
  });

  it("caps unresolved conversations at 5", () => {
    expect(points({ unresolvedThreads: 12 }, "5 unresolved conversations")).toBe(5 * R.perUnresolvedConversation);
  });

  it("applies the importance multiplier 1 + (importance - 1) x weight, never negative", () => {
    expect(score({}, 3).multiplier).toBe(2);
    expect(score({}, 0).multiplier).toBe(0.5);
    expect(score({}, 0).score).toBe(Math.round(score().score * 0.5));
    expect(score({}, -10).multiplier).toBe(0);
    expect(score({}, -10).score).toBe(0);
  });

  it("uses custom rules", () => {
    const rules = { ...R, agePerDay: 0, approved: 0, readyToMerge: 100, ageCapDays: 5 };
    const s = score({}, 1, rules);
    expect(s.parts).toEqual([{ label: "Ready to merge", points: 100 }]);
    expect(s.score).toBe(100);
    expect(score({}, 1, { ...R, ageCapDays: 5 }).parts[0]).toEqual({ label: "Open 5 days", points: 5 });
  });
});

describe("categorise", () => {
  const cat = (over: Partial<PullRequest>, viewer = VIEWER) => categorise(prFixture(over), viewer, NOW, 14);
  const notReady = { mergeStateStatus: "BLOCKED" as const, reviewDecision: "REVIEW_REQUIRED" as const };

  it("closed and merged PRs are closed", () => {
    expect(cat({ state: "CLOSED" })).toBe("closed");
    expect(cat({ state: "MERGED", isDraft: true })).toBe("closed");
  });

  it("drafts are work in progress even with your review requested", () => {
    expect(cat({ isDraft: true, requestedReviewers: [VIEWER] })).toBe("wip");
  });

  it("a review requested from the viewer needs attention, case-insensitively", () => {
    expect(cat({ requestedReviewers: [VIEWER], mergeable: "CONFLICTING" })).toBe("needs-attention");
    expect(cat({ requestedReviewers: ["VIEWER"], ...notReady })).toBe("needs-attention");
    expect(cat({ requestedReviewers: ["bob"], ...notReady })).toBe("waiting");
  });

  it("orders conflicts before failing before changes requested", () => {
    expect(cat({ mergeable: "CONFLICTING", ciStatus: "FAILURE", reviewDecision: "CHANGES_REQUESTED" })).toBe("conflicts");
    expect(cat({ ciStatus: "FAILURE", reviewDecision: "CHANGES_REQUESTED" })).toBe("failing");
    expect(cat({ reviewDecision: "CHANGES_REQUESTED", mergeStateStatus: "BLOCKED" })).toBe("changes-requested");
  });

  it("your own ready PR needs attention; someone else's is ready", () => {
    expect(cat({}, AUTHOR)).toBe("needs-attention");
    expect(cat({}, AUTHOR.toUpperCase())).toBe("needs-attention");
    expect(cat({})).toBe("ready");
  });

  it("stale, otherwise waiting", () => {
    expect(cat({ ...notReady, updatedAt: "2026-11-01T10:00:00Z" })).toBe("stale");
    expect(cat(notReady)).toBe("waiting");
  });
});
