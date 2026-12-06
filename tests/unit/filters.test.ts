import { describe, expect, it } from "vitest";
import { generateDemoData } from "@/lib/demo/generator";
import { activeFilterCount, applyFilters, matchesSearch } from "@/lib/filters/apply";
import { countViews, SUMMARY_CARD_IDS, VIEWS } from "@/lib/filters/views";
import { parseFilterParams, toSearchParams } from "@/lib/filters/url";
import { mergeReadiness } from "@/lib/pr/status";
import { DEFAULT_FILTERS, type FilterState } from "@/lib/validation/filters";

const now = new Date("2026-11-25T12:00:00Z");
const data = generateDemoData(now);
const ctx = { viewer: data.viewer.login, now, staleDays: 14 };
const prs = data.pullRequests;
const f = (over: Partial<FilterState>): FilterState => ({ ...DEFAULT_FILTERS, ...over });

describe("search", () => {
  const pr = prs.find((p) => p.state === "OPEN")!;
  it("matches title tokens case-insensitively", () => {
    expect(matchesSearch(pr, pr.title.toUpperCase())).toBe(true);
    expect(matchesSearch(pr, "zzz-not-present")).toBe(false);
  });
  it("matches #number exactly", () => {
    expect(matchesSearch(pr, `#${pr.number}`)).toBe(true);
    expect(matchesSearch(pr, `#${pr.number}9`)).toBe(false);
  });
});

describe("filters", () => {
  it("default view shows only open PRs", () => {
    expect(applyFilters(prs, DEFAULT_FILTERS, ctx).every((p) => p.state === "OPEN")).toBe(true);
  });

  it("combines filters with AND semantics", () => {
    const result = applyFilters(prs, f({ orgs: ["acme-corp"], ci: ["FAILURE"] }), ctx);
    expect(result.length).toBeGreaterThan(0);
    expect(result.every((p) => p.owner === "acme-corp" && p.ciStatus === "FAILURE")).toBe(true);
  });

  it("filters by readiness, draft, bots and age", () => {
    expect(applyFilters(prs, f({ readiness: ["READY"] }), ctx).every((p) => mergeReadiness(p) === "READY")).toBe(true);
    expect(applyFilters(prs, f({ draft: "only" }), ctx).every((p) => p.isDraft)).toBe(true);
    expect(applyFilters(prs, f({ bots: "exclude" }), ctx).every((p) => !p.author.isBot)).toBe(true);
    const aged = applyFilters(prs, f({ ageMin: 10 }), ctx);
    expect(aged.every((p) => now.getTime() - new Date(p.createdAt).getTime() >= 10 * 86_400_000)).toBe(true);
  });

  it("matches reviewers that are requested or have reviewed", () => {
    const result = applyFilters(prs, f({ reviewers: [data.viewer.login] }), ctx);
    expect(result.every((p) => p.requestedReviewers.includes(data.viewer.login) || p.reviewers.includes(data.viewer.login))).toBe(true);
  });

  it("filters by any of the chosen labels", () => {
    const labelled = prs.filter((p) => p.state === "OPEN" && p.labels.length > 0);
    const [a, b] = [labelled[0]!.labels[0]!.name, labelled.find((p) => !p.labels.some((l) => l.name === labelled[0]!.labels[0]!.name))!.labels[0]!.name];
    const out = applyFilters(prs, f({ labels: [a, b] }), ctx);
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((p) => p.labels.some((l) => l.name === a || l.name === b))).toBe(true);
    expect(out.length).toBeGreaterThan(applyFilters(prs, f({ labels: [a] }), ctx).length);
  });

  it("matches the branch filter against the source or the target branch, ignoring case", () => {
    const pr = prs.find((p) => p.state === "OPEN" && p.baseRef !== p.headRef)!;
    expect(applyFilters(prs, f({ branch: pr.baseRef.toUpperCase() }), ctx)).toContainEqual(pr);
    expect(applyFilters(prs, f({ branch: pr.headRef }), ctx)).toContainEqual(pr);
    expect(applyFilters(prs, f({ branch: "zzz-no-such-branch" }), ctx)).toEqual([]);
  });

  it("keeps PRs within the maximum age", () => {
    const out = applyFilters(prs, f({ ageMax: 3 }), ctx);
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((p) => (now.getTime() - Date.parse(p.createdAt)) / 86_400_000 < 4)).toBe(true);
    expect(out.length).toBeLessThan(applyFilters(prs, DEFAULT_FILTERS, ctx).length);
  });

  it("summary card counts equal the filtered table size", () => {
    const counts = countViews(prs, SUMMARY_CARD_IDS, ctx);
    for (const id of SUMMARY_CARD_IDS) {
      expect(applyFilters(prs, f({ view: id }), ctx)).toHaveLength(counts[id]);
      expect(counts[id]).toBeGreaterThan(0);
    }
  });

  it("needs-my-review never contains the viewer's own PRs", () => {
    expect(prs.filter((p) => VIEWS["needs-my-review"].matches(p, ctx)).every((p) => p.author.login !== ctx.viewer)).toBe(true);
  });

  it("counts active advanced filters", () => {
    expect(activeFilterCount(DEFAULT_FILTERS)).toBe(0);
    expect(activeFilterCount(f({ q: "x", view: "mine", labels: ["bug"], ageMax: 3, bots: "only" }))).toBe(3);
  });
});

describe("URL state", () => {
  it("round-trips a full filter state", () => {
    const state = f({ view: "blocked", q: "fix login", orgs: ["acme-corp"], labels: ["a,b", "bug"], ci: ["FAILURE", "PENDING"], ageMin: 2, ageMax: 30, draft: "exclude", bots: "only", branch: "main" });
    expect(parseFilterParams(new URLSearchParams(toSearchParams(state).toString()))).toEqual(state);
  });

  it("omits defaults and drops invalid values", () => {
    expect(toSearchParams(DEFAULT_FILTERS).toString()).toBe("");
    const parsed = parseFilterParams(new URLSearchParams("view=bogus&ci=WRONG&ageMin=abc&repo=acme-corp/web-app"));
    expect(parsed).toEqual(f({ repos: ["acme-corp/web-app"] }));
  });
});
