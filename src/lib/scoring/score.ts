// Pure, framework-free smart prioritisation (§8): one category per PR and a transparent priority score.
import { ageInDays, isStale, mergeReadiness } from "@/lib/pr/status";
import type { PullRequest } from "@/types/pr";
import type { ScoringRules } from "@/types/settings";

export const DEFAULT_SCORING_RULES: ScoringRules = {
  agePerDay: 1,
  ageCapDays: 30,
  reviewRequestedFromMe: 30,
  changesRequested: 10,
  approved: 10,
  awaitingReview: 8,
  ciFailing: 15,
  ciPending: 3,
  perUnresolvedConversation: 4,
  readyToMerge: 25,
  conflicts: 12,
  draft: -20,
  importanceWeight: 0.5,
  staleDays: 14,
};

export const CATEGORIES = [
  ["needs-attention", "Needs your attention"],
  ["ready", "Ready to merge"],
  ["failing", "Failing checks"],
  ["conflicts", "Merge conflicts"],
  ["changes-requested", "Changes requested"],
  ["waiting", "Waiting on someone else"],
  ["stale", "Stale"],
  ["wip", "Work in progress"],
] as const;
export type Category = (typeof CATEGORIES)[number][0] | "closed";
export const CATEGORY_LABEL = { ...Object.fromEntries(CATEGORIES), closed: "Closed or merged" } as Record<Category, string>;
export const CATEGORY_ORDER: Category[] = [...CATEGORIES.map(([id]) => id), "closed"];

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * One actionable group per PR, first match wins: drafts are work in progress; a review requested from
 * you (or your own PR that is ready to merge) needs your attention; then conflicts, failing checks,
 * changes requested, ready to merge, stale; everything else waits on someone else.
 */
export function categorise(pr: PullRequest, viewer: string, now: Date, staleDays: number): Category {
  if (pr.state !== "OPEN") return "closed";
  if (pr.isDraft) return "wip";
  if (pr.requestedReviewers.some((r) => same(r, viewer))) return "needs-attention";
  if (pr.mergeable === "CONFLICTING") return "conflicts";
  if (pr.ciStatus === "FAILURE") return "failing";
  if (pr.reviewDecision === "CHANGES_REQUESTED") return "changes-requested";
  if (mergeReadiness(pr) === "READY") return same(pr.author.login, viewer) ? "needs-attention" : "ready";
  if (isStale(pr, now, staleDays)) return "stale";
  return "waiting";
}

export interface ScorePart {
  label: string;
  points: number;
}

export interface PriorityScore {
  score: number;
  parts: ScorePart[];
  /** Multiplier from repository importance. */
  multiplier: number;
}

/**
 * Priority = round((sum of factor points) × importance multiplier). Factors: age (agePerDay per day
 * open, capped at ageCapDays), your review requested, review decision, CI state, unresolved
 * conversations (at most 5 count), ready to merge, conflicts, draft. Closed PRs score 0.
 */
export function priorityScore(pr: PullRequest, viewer: string, now: Date, importance: number, rules: ScoringRules): PriorityScore {
  if (pr.state !== "OPEN") return { score: 0, parts: [], multiplier: 1 };
  const parts: ScorePart[] = [];
  const add = (label: string, points: number) => {
    if (points !== 0) parts.push({ label, points });
  };
  const age = Math.max(0, Math.min(ageInDays(pr.createdAt, now), rules.ageCapDays));
  add(`Open ${age} day${age === 1 ? "" : "s"}`, age * rules.agePerDay);
  if (pr.requestedReviewers.some((r) => same(r, viewer))) add("Your review is requested", rules.reviewRequestedFromMe);
  if (pr.reviewDecision === "CHANGES_REQUESTED") add("Changes requested", rules.changesRequested);
  else if (pr.reviewDecision === "APPROVED") add("Approved", rules.approved);
  else if (pr.reviewDecision === "REVIEW_REQUIRED") add("Awaiting review", rules.awaitingReview);
  if (pr.ciStatus === "FAILURE") add("CI failing", rules.ciFailing);
  else if (pr.ciStatus === "PENDING") add("CI running", rules.ciPending);
  const threads = Math.min(pr.unresolvedThreads, 5);
  if (threads > 0) add(`${threads} unresolved conversation${threads === 1 ? "" : "s"}`, threads * rules.perUnresolvedConversation);
  if (mergeReadiness(pr) === "READY") add("Ready to merge", rules.readyToMerge);
  if (pr.mergeable === "CONFLICTING") add("Merge conflicts", rules.conflicts);
  if (pr.isDraft) add("Draft", rules.draft);
  const multiplier = Math.max(0, 1 + (importance - 1) * rules.importanceWeight);
  const sum = parts.reduce((s, p) => s + p.points, 0);
  return { score: Math.round(sum * multiplier), parts, multiplier };
}
