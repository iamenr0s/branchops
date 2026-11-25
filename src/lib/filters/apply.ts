import { VIEWS, type FilterContext } from "@/lib/filters/views";
import { ageInDays, isDependencyBot, mergeReadiness } from "@/lib/pr/status";
import type { FilterState } from "@/lib/validation/filters";
import type { PullRequest } from "@/types/pr";

/** Instant search: every whitespace-separated token must match somewhere. `#123` matches the PR number. */
export function matchesSearch(pr: PullRequest, query: string): boolean {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = [pr.title, pr.repoFullName, pr.author.login, pr.author.name ?? "", pr.headRef, pr.baseRef, ...pr.labels.map((l) => l.name)]
    .join(" ")
    .toLowerCase();
  return tokens.every((t) => (t.startsWith("#") ? String(pr.number) === t.slice(1) : haystack.includes(t)));
}

const inList = (selected: string[], value: string) => selected.length === 0 || selected.includes(value);
const tri = (mode: FilterState["draft"], value: boolean) => mode === "any" || (mode === "only" ? value : !value);

export function matchesFilters(pr: PullRequest, f: FilterState, ctx: FilterContext): boolean {
  if (!VIEWS[f.view].matches(pr, ctx)) return false;
  if (!inList(f.orgs, pr.owner) || !inList(f.repos, pr.repoFullName) || !inList(f.authors, pr.author.login)) return false;
  if (f.reviewers.length > 0 && !f.reviewers.some((r) => pr.requestedReviewers.includes(r) || pr.reviewers.includes(r))) return false;
  if (f.labels.length > 0 && !f.labels.some((l) => pr.labels.some((pl) => pl.name === l))) return false;
  if (f.branch) {
    const b = f.branch.toLowerCase();
    if (!pr.headRef.toLowerCase().includes(b) && !pr.baseRef.toLowerCase().includes(b)) return false;
  }
  if (!inList(f.review, pr.reviewDecision) || !inList(f.ci, pr.ciStatus) || !inList(f.readiness, mergeReadiness(pr))) return false;
  const age = ageInDays(pr.createdAt, ctx.now);
  if (f.ageMin !== undefined && age < f.ageMin) return false;
  if (f.ageMax !== undefined && age > f.ageMax) return false;
  if (!tri(f.draft, pr.isDraft) || !tri(f.bots, pr.author.isBot || isDependencyBot(pr.author.login))) return false;
  return matchesSearch(pr, f.q);
}

export function applyFilters(prs: PullRequest[], f: FilterState, ctx: FilterContext): PullRequest[] {
  return prs.filter((pr) => matchesFilters(pr, f, ctx));
}

/** Number of advanced filters in use (excludes view and search), for the filter button badge. */
export function activeFilterCount(f: FilterState): number {
  return (
    [f.orgs, f.repos, f.authors, f.reviewers, f.labels, f.review, f.ci, f.readiness].filter((l) => l.length > 0).length +
    [f.branch !== "", f.ageMin !== undefined || f.ageMax !== undefined, f.draft !== "any", f.bots !== "any"].filter(Boolean).length
  );
}
