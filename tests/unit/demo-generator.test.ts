import { describe, expect, it } from "vitest";
import { generateDemoData } from "@/lib/demo/generator";
import { VIEWS } from "@/lib/filters/views";
import { isDependencyBot, isStale, mergeReadiness } from "@/lib/pr/status";

const now = new Date("2026-11-25T12:00:00Z");
const data = generateDemoData(now);
const open = data.pullRequests.filter((p) => p.state === "OPEN");
const ctx = { viewer: data.viewer.login, now, staleDays: 14 };

describe("demo generator", () => {
  it("is deterministic for the same seed and time", () => {
    expect(generateDemoData(now)).toEqual(data);
  });

  it("meets the minimum dataset sizes (§13)", () => {
    expect(data.organisations.filter((o) => o.kind === "ORGANIZATION").length).toBeGreaterThanOrEqual(2);
    expect(data.repositories.length).toBeGreaterThanOrEqual(5);
    expect(data.developers.filter((d) => !d.isBot).length).toBeGreaterThanOrEqual(10);
    expect(open.length).toBeGreaterThanOrEqual(50);
  });

  it("covers every required state", () => {
    expect(new Set(open.map((p) => p.reviewDecision))).toEqual(new Set(["APPROVED", "CHANGES_REQUESTED", "REVIEW_REQUIRED", "NONE"]));
    expect(open.some((p) => p.ciStatus === "SUCCESS")).toBe(true);
    expect(open.some((p) => p.ciStatus === "FAILURE")).toBe(true);
    expect(open.some((p) => p.ciStatus === "PENDING")).toBe(true);
    expect(open.some((p) => p.mergeable === "CONFLICTING")).toBe(true);
    expect(open.some((p) => p.author.login === "dependabot[bot]")).toBe(true);
    expect(open.some((p) => p.author.login === "renovate[bot]")).toBe(true);
    expect(open.some((p) => isStale(p, now))).toBe(true);
    expect(open.some((p) => p.isDraft)).toBe(true);
    expect(open.some((p) => mergeReadiness(p) === "READY")).toBe(true);
    expect(open.some((p) => p.requestedReviewers.includes(data.viewer.login))).toBe(true);
    expect(data.pullRequests.some((p) => VIEWS["merged-this-week"].matches(p, ctx))).toBe(true);
  });

  it("produces internally consistent PRs", () => {
    const ids = new Set(data.pullRequests.map((p) => p.id));
    expect(ids.size).toBe(data.pullRequests.length);
    for (const pr of data.pullRequests) {
      expect(new Date(pr.createdAt).getTime()).toBeLessThanOrEqual(now.getTime());
      expect(new Date(pr.updatedAt).getTime()).toBeGreaterThanOrEqual(new Date(pr.createdAt).getTime());
      expect(pr.requestedReviewers).not.toContain(pr.author.login);
      if (pr.state === "MERGED") expect(pr.mergedAt).not.toBeNull();
      if (pr.state === "OPEN") expect(pr.mergedAt).toBeNull();
      if (pr.firstReviewAt) expect(new Date(pr.firstReviewAt).getTime()).toBeGreaterThanOrEqual(new Date(pr.createdAt).getTime());
      if (isDependencyBot(pr.author.login)) expect(pr.labels.map((l) => l.name)).toContain("dependencies");
    }
  });
});
