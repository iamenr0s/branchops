// Pure, framework-free: turns two observations of the PR working set into notification events.
// Events fire on transitions (false → true), so an unchanged state never notifies twice.
import { isStale, mergeReadiness } from "@/lib/pr/status";
import type { PullRequest } from "@/types/pr";
import type { NotificationChannel, NotificationEvent, NotificationPrefs, WebhookKind } from "@/types/settings";

export interface PrFlags {
  reviewRequested: boolean;
  approved: boolean;
  checksFailed: boolean;
  ready: boolean;
  conflict: boolean;
  stale: boolean;
  comments: number;
}

export type Snapshot = Map<string, PrFlags>;

export interface DerivedEvent {
  event: NotificationEvent;
  prId: string;
  title: string;
  url: string | null;
  /** Unique per user: the same transition seen twice (e.g. by two replicas) is stored once. */
  dedupeKey: string;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function prFlags(pr: PullRequest, viewer: string, now: Date, staleDays: number): PrFlags {
  return {
    reviewRequested: pr.requestedReviewers.some((r) => same(r, viewer)),
    approved: pr.reviewDecision === "APPROVED",
    checksFailed: pr.ciStatus === "FAILURE",
    ready: mergeReadiness(pr) === "READY",
    conflict: pr.mergeable === "CONFLICTING",
    stale: isStale(pr, now, staleDays),
    comments: pr.commentCount,
  };
}

export const EVENT_LABEL: Record<NotificationEvent, string> = {
  REVIEW_REQUESTED: "Review requested",
  APPROVED: "Approved",
  CHECKS_FAILED: "Checks failed",
  READY_TO_MERGE: "Ready to merge",
  MERGE_CONFLICT: "Merge conflict",
  NEW_COMMENT: "New comment",
  STALE: "Stale",
};

/**
 * Events for every relevant false → true transition between `prev` and the current PRs.
 * Review requests notify the requested reviewer; approvals, failed checks, ready, conflicts and stale
 * notify the author; new comments notify the author and anyone reviewing.
 * `prev === null` means "first observation": nothing fires (we cannot tell what is new).
 */
export function deriveEvents(prev: Snapshot | null, prs: PullRequest[], viewer: string, now: Date, staleDays: number): { events: DerivedEvent[]; next: Snapshot } {
  const next: Snapshot = new Map();
  const events: DerivedEvent[] = [];
  for (const pr of prs) {
    if (pr.state !== "OPEN") continue;
    const cur = prFlags(pr, viewer, now, staleDays);
    next.set(pr.id, cur);
    if (!prev) continue;
    const old = prev.get(pr.id);
    const mine = same(pr.author.login, viewer);
    const involved = mine || cur.reviewRequested || pr.reviewers.some((r) => same(r, viewer));
    const rose = (k: Exclude<keyof PrFlags, "comments">) => cur[k] && !(old?.[k] ?? false);
    const emit = (event: NotificationEvent) =>
      events.push({
        event,
        prId: pr.id,
        title: `${EVENT_LABEL[event]}: ${pr.repoFullName}#${pr.number} ${pr.title}`.slice(0, 300),
        url: pr.url,
        dedupeKey: `${event}:${pr.id}:${pr.updatedAt}`,
      });
    if (rose("reviewRequested")) emit("REVIEW_REQUESTED");
    if (mine && rose("approved")) emit("APPROVED");
    if (mine && rose("checksFailed")) emit("CHECKS_FAILED");
    if (mine && rose("ready")) emit("READY_TO_MERGE");
    if (mine && rose("conflict")) emit("MERGE_CONFLICT");
    if (mine && rose("stale")) emit("STALE");
    // A PR seen for the first time has no comment baseline: only count growth on known PRs.
    if (involved && old && cur.comments > old.comments) emit("NEW_COMMENT");
  }
  return { events, next };
}

/** Channels one event goes to: enabled in the preferences and, for webhooks, a configured and enabled target. */
export function routeEvent(event: NotificationEvent, prefs: NotificationPrefs, targets: ReadonlySet<WebhookKind>): NotificationChannel[] {
  const p = prefs[event];
  const channels: NotificationChannel[] = [];
  if (p.inApp) channels.push("inApp");
  if (p.slack && targets.has("SLACK")) channels.push("slack");
  if (p.teams && targets.has("TEAMS")) channels.push("teams");
  return channels;
}
