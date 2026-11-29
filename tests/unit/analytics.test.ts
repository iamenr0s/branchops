import { describe, expect, it } from "vitest";
import { buckets, computeAnalytics, durationStat } from "@/lib/analytics/metrics";
import { generateDemoData } from "@/lib/demo/generator";
import type { PullRequest } from "@/types/pr";
import { prFixture } from "../fixtures/detail";

// Fixed 7-day window: 2026-11-14T00:00Z .. 2026-11-21T00:00Z (daily buckets, snapshots at each bucket end).
const FROM = new Date("2026-11-14T00:00:00Z");
const TO = new Date("2026-11-21T00:00:00Z");
const NOW = TO;
const pr = (id: string, over: Partial<PullRequest>) => prFixture({ id, repoFullName: "acme/web", ...over });

const FIXTURES: PullRequest[] = [
  // Merged inside the range after 10 h, first review after 2 h.
  pr("a", { state: "MERGED", createdAt: "2026-11-15T00:00:00Z", firstReviewAt: "2026-11-15T02:00:00Z", mergedAt: "2026-11-15T10:00:00Z", closedAt: "2026-11-15T10:00:00Z", updatedAt: "2026-11-15T10:00:00Z" }),
  // Merged inside the range after 30 h, first review after 6 h.
  pr("b", { state: "MERGED", repoFullName: "acme/api", createdAt: "2026-11-16T00:00:00Z", firstReviewAt: "2026-11-16T06:00:00Z", mergedAt: "2026-11-17T06:00:00Z", closedAt: "2026-11-17T06:00:00Z", updatedAt: "2026-11-17T06:00:00Z" }),
  // Merged before the range: excluded from range metrics.
  pr("c", { state: "MERGED", createdAt: "2026-11-01T00:00:00Z", firstReviewAt: "2026-11-01T01:00:00Z", mergedAt: "2026-11-10T00:00:00Z", closedAt: "2026-11-10T00:00:00Z", updatedAt: "2026-11-10T00:00:00Z" }),
  // Closed without merging inside the range, CI failing.
  pr("d", { state: "CLOSED", ciStatus: "FAILURE", createdAt: "2026-11-12T00:00:00Z", firstReviewAt: null, closedAt: "2026-11-18T00:00:00Z", updatedAt: "2026-11-18T00:00:00Z" }),
  // Open and stale: created 30 days before NOW, last activity on 1 Nov; CI pending.
  pr("e", { createdAt: "2026-10-22T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z", firstReviewAt: null, ciStatus: "PENDING" }),
  // Open, new, failing CI.
  pr("f", { createdAt: "2026-11-20T12:00:00Z", updatedAt: "2026-11-20T12:00:00Z", firstReviewAt: null, ciStatus: "FAILURE" }),
];

const report = (repos?: string[]) => computeAnalytics(FIXTURES, { from: FROM, to: TO, now: NOW, staleDays: 14, repos });

describe("durationStat", () => {
  it("returns nulls for no samples", () => {
    expect(durationStat([])).toEqual({ count: 0, meanHours: null, medianHours: null, p90Hours: null });
  });

  it("computes mean, median (even and odd) and nearest-rank p90", () => {
    expect(durationStat([4, 1, 3, 2])).toEqual({ count: 4, meanHours: 2.5, medianHours: 2.5, p90Hours: 4 });
    expect(durationStat([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).p90Hours).toBe(9);
    expect(durationStat([5, 1, 9]).medianHours).toBe(5);
  });
});

describe("buckets", () => {
  it("uses days up to 31 days and weeks beyond", () => {
    expect(buckets(FROM, TO).size).toBe("day");
    expect(buckets(FROM, TO).starts).toHaveLength(7);
    const long = buckets(new Date("2026-08-23T00:00:00Z"), TO);
    expect(long.size).toBe("week");
    expect(long.starts).toHaveLength(13);
  });
});

describe("computeAnalytics", () => {
  it("averages time to merge over PRs merged in the range", () => {
    expect(report().timeToMerge).toEqual({ count: 2, meanHours: 20, medianHours: 20, p90Hours: 30 });
  });

  it("measures time to first review over reviews submitted in the range", () => {
    expect(report().timeToFirstReview).toEqual({ count: 2, meanHours: 4, medianHours: 4, p90Hours: 6 });
  });

  it("counts throughput per bucket and per week", () => {
    const t = report().throughput;
    expect(t.total).toBe(2);
    expect(t.perWeek).toBe(2);
    expect(t.series.map((p) => p.value)).toEqual([0, 1, 0, 1, 0, 0, 0]);
    expect(t.series[0]!.start).toBe(FROM.toISOString());
  });

  it("counts open PRs at the end of each bucket", () => {
    // 15th 00:00: a (created at that instant), d, e. 16th: b, d, e. 17th: b, d, e. 18th: d closed at that instant → e.
    // 21st: e, f.
    expect(report().openTrend.map((p) => p.value)).toEqual([3, 3, 3, 1, 1, 1, 2]);
  });

  it("counts stale PRs from the latest known activity", () => {
    // e's last activity is 1 Nov: exactly 14 days old at the first snapshot. d's created date (12th) never ages 14 days.
    expect(report().staleTrend.map((p) => p.value)).toEqual([1, 1, 1, 1, 1, 1, 1]);
  });

  it("summarises activity by repository, busiest first", () => {
    expect(report().activityByRepo).toEqual([
      { repo: "acme/web", opened: 2, merged: 1, closed: 1, open: 2 },
      { repo: "acme/api", opened: 1, merged: 1, closed: 0, open: 0 },
    ]);
  });

  it("computes CI failure rate over concluded checks of PRs active in the range", () => {
    // Active and concluded: a, b (success), d, f (failure). c ended before the range; e is pending.
    const ci = report().ciFailure;
    expect(ci.overall).toEqual({ repo: "All repositories", concluded: 4, failing: 2, rate: 0.5 });
    expect(ci.byRepo).toEqual([
      { repo: "acme/api", concluded: 1, failing: 0, rate: 0 },
      { repo: "acme/web", concluded: 3, failing: 2, rate: 2 / 3 },
    ]);
  });

  it("buckets open PRs by age at `now`, with bucket bounds exclusive at the top", () => {
    const counts = Object.fromEntries(report().ageDistribution.map((b) => [b.label, b.count]));
    expect(counts).toEqual({ "< 1 day": 1, "1–3 days": 0, "3–7 days": 0, "1–2 weeks": 0, "2–4 weeks": 0, "30+ days": 1 });
  });

  it("filters by repository", () => {
    const r = report(["acme/api"]);
    expect(r.timeToMerge.count).toBe(1);
    expect(r.activityByRepo.map((a) => a.repo)).toEqual(["acme/api"]);
    expect(r.ageDistribution.reduce((s, b) => s + b.count, 0)).toBe(0);
  });

  it("produces non-empty metrics for the demo dataset", () => {
    const now = new Date("2026-11-21T10:00:00Z");
    const { pullRequests } = generateDemoData(now);
    const r = computeAnalytics(pullRequests, { from: new Date(now.getTime() - 30 * 86_400_000), to: now, now, staleDays: 14 });
    expect(r.timeToMerge.count).toBeGreaterThan(0);
    expect(r.timeToFirstReview.count).toBeGreaterThan(0);
    expect(r.ciFailure.overall.concluded).toBeGreaterThan(0);
    expect(r.staleTrend.at(-1)!.value).toBeGreaterThan(0);
    expect(r.ageDistribution.reduce((s, b) => s + b.count, 0)).toBe(pullRequests.filter((p) => p.state === "OPEN").length);
  });
});
