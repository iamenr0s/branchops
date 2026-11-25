import { startOfWeek } from "date-fns";
import { ageInDays, isDependencyBot, isStale, mergeReadiness } from "@/lib/pr/status";
import type { ViewId } from "@/lib/validation/filters";
import type { PullRequest } from "@/types/pr";

export interface FilterContext {
  viewer: string;
  now: Date;
  staleDays: number;
}

export interface ViewDefinition {
  id: ViewId;
  label: string;
  description: string;
  matches: (pr: PullRequest, ctx: FilterContext) => boolean;
}

const open = (pr: PullRequest) => pr.state === "OPEN";
const RECENTLY_MERGED_DAYS = 14;

export const VIEWS: Record<ViewId, ViewDefinition> = {
  all: { id: "all", label: "All pull requests", description: "Every open pull request", matches: open },
  mine: { id: "mine", label: "My pull requests", description: "Open pull requests you authored", matches: (pr, c) => open(pr) && pr.author.login === c.viewer },
  "needs-my-review": {
    id: "needs-my-review",
    label: "Needs my review",
    description: "Your review is requested",
    matches: (pr, c) => open(pr) && !pr.isDraft && pr.requestedReviewers.includes(c.viewer),
  },
  "awaiting-review": {
    id: "awaiting-review",
    label: "Awaiting review",
    description: "Open, not draft, still needs approving reviews",
    matches: (pr) => open(pr) && !pr.isDraft && (pr.reviewDecision === "REVIEW_REQUIRED" || (pr.reviewDecision === "NONE" && pr.requestedReviewers.length > 0)),
  },
  approved: { id: "approved", label: "Approved", description: "Review decision is approved", matches: (pr) => open(pr) && pr.reviewDecision === "APPROVED" },
  ready: { id: "ready", label: "Ready to merge", description: "Every merge requirement is met", matches: (pr) => mergeReadiness(pr) === "READY" },
  blocked: { id: "blocked", label: "Blocked", description: "Something prevents merging", matches: (pr) => mergeReadiness(pr) === "BLOCKED" },
  "failed-checks": { id: "failed-checks", label: "Failed checks", description: "CI is failing", matches: (pr) => open(pr) && pr.ciStatus === "FAILURE" },
  conflicts: { id: "conflicts", label: "Merge conflicts", description: "Conflicts with the base branch", matches: (pr) => open(pr) && pr.mergeable === "CONFLICTING" },
  stale: { id: "stale", label: "Stale pull requests", description: "No activity for the stale threshold", matches: (pr, c) => isStale(pr, c.now, c.staleDays) },
  drafts: { id: "drafts", label: "Drafts", description: "Work in progress", matches: (pr) => open(pr) && pr.isDraft },
  dependencies: { id: "dependencies", label: "Dependabot and Renovate", description: "Dependency update bots", matches: (pr) => open(pr) && isDependencyBot(pr.author.login) },
  "recently-merged": {
    id: "recently-merged",
    label: "Recently merged",
    description: `Merged in the last ${RECENTLY_MERGED_DAYS} days`,
    matches: (pr, c) => pr.state === "MERGED" && pr.mergedAt !== null && ageInDays(pr.mergedAt, c.now) < RECENTLY_MERGED_DAYS,
  },
  "merged-this-week": {
    id: "merged-this-week",
    label: "Merged this week",
    description: "Merged since Monday",
    matches: (pr, c) => pr.mergedAt !== null && new Date(pr.mergedAt) >= startOfWeek(c.now, { weekStartsOn: 1 }),
  },
};

/** Predefined views listed in the sidebar (§4). */
export const PREDEFINED_VIEW_IDS: ViewId[] = [
  "all", "mine", "needs-my-review", "ready", "blocked", "failed-checks", "conflicts", "stale", "dependencies", "recently-merged",
];

/** Summary cards (§2), each backed by a view so clicking it filters the table. */
export const SUMMARY_CARD_IDS: ViewId[] = [
  "all", "ready", "awaiting-review", "needs-my-review", "approved", "failed-checks", "conflicts", "stale", "drafts", "merged-this-week",
];

export const SUMMARY_CARD_LABELS: Partial<Record<ViewId, string>> = { all: "Open PRs", "merged-this-week": "Merged this week" };

export function countViews(prs: PullRequest[], ids: ViewId[], ctx: FilterContext): Record<ViewId, number> {
  const counts = Object.fromEntries(ids.map((id) => [id, 0])) as Record<ViewId, number>;
  for (const pr of prs) for (const id of ids) if (VIEWS[id].matches(pr, ctx)) counts[id]++;
  return counts;
}
