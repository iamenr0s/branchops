import { beforeEach, describe, expect, it } from "vitest";
import type { UserContext } from "@/server/services/pr-pipeline";
import { listNotifications, listTargets, markRead, recordObservation, setPref, setTarget } from "@/server/services/notifications";
import type { PullRequest } from "@/types/pr";
import { prFixture, VIEWER } from "../fixtures/detail";

const ctx = { mode: "demo" } as UserContext;
const g = globalThis as Record<string, unknown>;
const NOW = new Date("2026-11-21T10:00:00Z");
const me = { login: VIEWER, name: null, avatarUrl: null, isBot: false };
/** Viewer's own PR, approved and ready to merge. */
const own = (over: Partial<PullRequest> = {}) => prFixture({ author: me, ...over });
const observe = (prs: PullRequest[]) => recordObservation(ctx, VIEWER, prs, 14, NOW);

beforeEach(() => {
  delete g.__prccDemoNotify;
  delete g.__prccNotifySnapshots;
});

describe("notifications (demo)", () => {
  it("seeds on the first observation, then fires only on new transitions", async () => {
    expect(await observe([own()])).toBe(2);
    let list = await listNotifications(ctx);
    expect(list.items.map((n) => n.event).sort()).toEqual(["APPROVED", "READY_TO_MERGE"]);
    expect(list.unread).toBe(2);

    expect(await observe([own()])).toBe(0);
    expect(await observe([own({ ciStatus: "FAILURE", updatedAt: "2026-11-21T09:00:00Z" })])).toBe(1);
    list = await listNotifications(ctx);
    expect(list.items[0]).toMatchObject({ event: "CHECKS_FAILED", read: false });
    expect(list.items).toHaveLength(3);
  });

  it("markRead marks the given ids, or all", async () => {
    await observe([own()]);
    const { items } = await listNotifications(ctx);
    await markRead(ctx, [items[0]!.id]);
    expect((await listNotifications(ctx)).unread).toBe(1);
    await markRead(ctx);
    expect((await listNotifications(ctx)).unread).toBe(0);
  });

  it("does not store events whose inApp preference is off", async () => {
    await setPref(ctx, "APPROVED", "inApp", false);
    await observe([own()]);
    expect((await listNotifications(ctx)).items.map((n) => n.event)).toEqual(["READY_TO_MERGE"]);
  });

  it("listTargets exposes only the host, never the URL", async () => {
    const url = "https://hooks.slack.com/services/T000/B000/SECRETTOKEN";
    await setTarget(ctx, "SLACK", url);
    const targets = await listTargets(ctx);
    expect(targets).toEqual([
      { kind: "SLACK", configured: true, enabled: true, host: "hooks.slack.com" },
      { kind: "TEAMS", configured: false, enabled: false, host: null },
    ]);
    expect(JSON.stringify(targets)).not.toContain("SECRETTOKEN");
  });
});
