import { describe, expect, it } from "vitest";
import { deriveEvents, routeEvent, type Snapshot } from "@/lib/notifications/derive";
import { NOTIFICATION_EVENTS, type NotificationPrefs, type WebhookKind } from "@/types/settings";
import type { PullRequest } from "@/types/pr";
import { AUTHOR, prFixture, VIEWER } from "../fixtures/detail";

const NOW = new Date("2026-11-21T10:00:00Z");
const STALE = 14;
/** A quiet open PR: no flag set (not approved, not ready, green CI, fresh). */
const quiet = (over: Partial<PullRequest> = {}) => prFixture({ reviewDecision: "REVIEW_REQUIRED", mergeStateStatus: "BLOCKED", ...over });
const derive = (prev: Snapshot | null, prs: PullRequest[], viewer = VIEWER) => deriveEvents(prev, prs, viewer, NOW, STALE);
/** Snapshot of `before`, then the events for `after`. */
const transition = (before: PullRequest, after: PullRequest, viewer = VIEWER) => derive(derive(new Map(), [before], viewer).next, [after], viewer).events;
const kinds = (events: { event: string }[]) => events.map((e) => e.event).sort();

describe("deriveEvents", () => {
  it("first observation (prev=null) fires nothing but fills the snapshot", () => {
    const pr = prFixture({ requestedReviewers: [VIEWER] });
    const { events, next } = derive(null, [pr]);
    expect(events).toEqual([]);
    expect(next.get(pr.id)).toMatchObject({ reviewRequested: true, approved: true, ready: true, comments: 0 });
  });

  it("an empty baseline (demo seeding) fires current true flags", () => {
    const own = quiet({ author: { login: VIEWER, name: null, avatarUrl: null, isBot: false }, reviewDecision: "APPROVED", mergeStateStatus: "CLEAN" });
    expect(kinds(derive(new Map(), [own]).events)).toEqual(["APPROVED", "READY_TO_MERGE"]);
  });

  it("fires a transition exactly once", () => {
    const before = quiet();
    const after = quiet({ requestedReviewers: [VIEWER] });
    const first = derive(derive(new Map(), [before]).next, [after]);
    expect(kinds(first.events)).toEqual(["REVIEW_REQUESTED"]);
    expect(derive(first.next, [after]).events).toEqual([]);
  });

  it("REVIEW_REQUESTED goes to the requested viewer on someone else's PR, case-insensitively", () => {
    expect(kinds(transition(quiet(), quiet({ requestedReviewers: ["VIEWER"] })))).toEqual(["REVIEW_REQUESTED"]);
  });

  it("APPROVED, CHECKS_FAILED, READY_TO_MERGE, MERGE_CONFLICT and STALE notify only the author", () => {
    const change: Array<[string, Partial<PullRequest>]> = [
      ["APPROVED", { reviewDecision: "APPROVED" }],
      ["CHECKS_FAILED", { ciStatus: "FAILURE" }],
      ["READY_TO_MERGE", { mergeStateStatus: "CLEAN" }],
      ["MERGE_CONFLICT", { mergeable: "CONFLICTING", mergeStateStatus: "DIRTY" }],
      ["STALE", { updatedAt: "2026-11-01T10:00:00Z" }],
    ];
    for (const [event, over] of change) {
      expect(kinds(transition(quiet(), quiet(over), AUTHOR))).toEqual([event]);
      expect(transition(quiet(), quiet(over), VIEWER)).toEqual([]);
    }
  });

  it("NEW_COMMENT when comments grow on a PR the viewer authors or reviews only", () => {
    const more = { commentCount: 3 };
    expect(kinds(transition(quiet(), quiet(more), AUTHOR))).toEqual(["NEW_COMMENT"]);
    expect(kinds(transition(quiet({ reviewers: [VIEWER] }), quiet({ reviewers: [VIEWER], ...more })))).toEqual(["NEW_COMMENT"]);
    expect(transition(quiet({ reviewers: ["dave"] }), quiet({ reviewers: ["dave"], ...more }))).toEqual([]);
  });

  it("no NEW_COMMENT for a PR absent from prev", () => {
    const other = quiet({ id: "acme/web#1" });
    const { next } = derive(new Map(), [other], AUTHOR);
    expect(derive(next, [quiet({ commentCount: 5 })], AUTHOR).events).toEqual([]);
  });

  it("ignores closed PRs", () => {
    const closed = prFixture({ state: "CLOSED", requestedReviewers: [VIEWER] });
    const { events, next } = derive(new Map(), [closed]);
    expect(events).toEqual([]);
    expect(next.size).toBe(0);
  });

  it("dedupeKey contains event, prId and updatedAt", () => {
    const after = quiet({ requestedReviewers: [VIEWER] });
    const [e] = transition(quiet(), after);
    expect(e).toMatchObject({ prId: after.id, url: after.url, dedupeKey: `REVIEW_REQUESTED:${after.id}:${after.updatedAt}` });
    expect(e!.title).toContain(`${after.repoFullName}#${after.number}`);
  });
});

describe("routeEvent", () => {
  const prefs = (over: Partial<NotificationPrefs[keyof NotificationPrefs]> = {}) =>
    Object.fromEntries(NOTIFICATION_EVENTS.map((e) => [e, { inApp: true, slack: false, teams: false, ...over }])) as NotificationPrefs;
  const both = new Set<WebhookKind>(["SLACK", "TEAMS"]);

  it("honours inApp", () => {
    expect(routeEvent("APPROVED", prefs(), new Set())).toEqual(["inApp"]);
    expect(routeEvent("APPROVED", prefs({ inApp: false }), both)).toEqual([]);
  });

  it("sends to slack/teams only when the pref is on and the target is enabled", () => {
    expect(routeEvent("APPROVED", prefs({ slack: true, teams: true }), both)).toEqual(["inApp", "slack", "teams"]);
    expect(routeEvent("APPROVED", prefs({ slack: true, teams: true }), new Set(["TEAMS"]))).toEqual(["inApp", "teams"]);
    expect(routeEvent("APPROVED", prefs(), both)).toEqual(["inApp"]);
  });
});
