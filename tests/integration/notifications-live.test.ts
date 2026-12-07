import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotFoundError } from "@/lib/data-source/types";
import { WebhookDeliveryError } from "@/lib/notifications/deliver";
import type { UserContext } from "@/server/services/pr-pipeline";
import {
  defaultPrefs, deliver, getPrefs, listNotifications, listTargets, markRead, recordObservation, removeTarget, setPref, setTarget, setTargetEnabled,
} from "@/server/services/notifications";
import type { PullRequest } from "@/types/pr";
import { prFixture, VIEWER } from "../fixtures/detail";
import type { createMemoryPrisma } from "../fixtures/memory-prisma";

const db = vi.hoisted(() => {
  process.env.ENCRYPTION_KEYS = `test:${Buffer.alloc(32, 9).toString("base64")}`;
  return { client: null as unknown as ReturnType<typeof createMemoryPrisma> };
});
const post = vi.hoisted(() => vi.fn());
vi.mock("@/server/db/prisma", async () => {
  const { createMemoryPrisma: create, SERVICE_MODELS } = await import("../fixtures/memory-prisma");
  db.client = create(SERVICE_MODELS);
  return { prisma: db.client };
});
vi.mock("@/lib/notifications/deliver", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/notifications/deliver")>()),
  postWebhook: post,
}));

const alice = { mode: "github", userId: "alice" } as UserContext;
const bob = { mode: "github", userId: "bob" } as UserContext;
const SLACK_URL = "https://hooks.slack.com/services/T000/B000/SECRETTOKEN";
const NOW = new Date("2026-11-21T10:00:00Z");
const me = { login: VIEWER, name: null, avatarUrl: null, isBot: false };
/** The viewer's own PR, approved and ready to merge: each one yields APPROVED and READY_TO_MERGE. */
const own = (n: number, over: Partial<PullRequest> = {}) => prFixture({ id: `acme/web#${n}`, number: n, author: me, ...over });
const observe = (ctx: UserContext, prs: PullRequest[]) => recordObservation(ctx, VIEWER, prs, 14, NOW);
const audit = () => db.client.auditLog!.rows;

beforeEach(() => {
  db.client.reset();
  post.mockReset();
  delete (globalThis as Record<string, unknown>).__prccNotifySnapshots;
});

describe("preferences (live)", () => {
  it("starts from the defaults and stores one row per changed event, per user", async () => {
    expect(await getPrefs(alice)).toEqual(defaultPrefs());
    const prefs = await setPref(alice, "APPROVED", "slack", true);
    expect(prefs.APPROVED).toEqual({ inApp: true, slack: true, teams: false });
    expect((await setPref(alice, "APPROVED", "inApp", false)).APPROVED).toEqual({ inApp: false, slack: true, teams: false });
    expect(db.client.notificationPreference!.rows).toHaveLength(1);
    expect((await getPrefs(bob)).APPROVED).toEqual(defaultPrefs().APPROVED);
  });
});

describe("in-app notifications (live)", () => {
  it("stays silent on the first observation after a restart, then stores each transition once", async () => {
    expect(await observe(alice, [own(1)])).toBe(0);
    expect(await observe(alice, [own(1), own(2)])).toBe(2);
    expect(await observe(alice, [own(1), own(2)])).toBe(0);
    const list = await listNotifications(alice);
    expect(list.unread).toBe(2);
    expect(list.items.map((n) => n.event).sort()).toEqual(["APPROVED", "READY_TO_MERGE"]);
    expect(list.items[0]).toMatchObject({ prId: "acme/web#2", read: false, createdAt: expect.stringMatching(/Z$/) });
  });

  it("never stores the same event twice, even when observed again after a restart", async () => {
    await observe(alice, []);
    await observe(alice, [own(1)]);
    delete (globalThis as Record<string, unknown>).__prccNotifySnapshots;
    await observe(alice, []);
    await observe(alice, [own(1)]);
    expect(db.client.notification!.rows).toHaveLength(2);
  });

  it("marks the given ids, or all, and only the caller's own", async () => {
    await observe(alice, []);
    await observe(alice, [own(1)]);
    await observe(bob, []);
    await observe(bob, [own(1)]);
    const [first] = (await listNotifications(alice)).items;
    await markRead(alice, [first!.id]);
    expect((await listNotifications(alice)).unread).toBe(1);
    await markRead(bob, [(await listNotifications(alice)).items[1]!.id]); // someone else's id: ignored
    expect((await listNotifications(alice)).unread).toBe(1);
    await markRead(alice);
    expect((await listNotifications(alice)).unread).toBe(0);
    expect((await listNotifications(bob)).unread).toBe(2);
  });

  it("does not store events whose in-app preference is off", async () => {
    await setPref(alice, "APPROVED", "inApp", false);
    await observe(alice, []);
    await observe(alice, [own(1)]);
    expect((await listNotifications(alice)).items.map((n) => n.event)).toEqual(["READY_TO_MERGE"]);
  });
});

describe("webhook targets (live)", () => {
  it("stores the URL encrypted and shows only its host", async () => {
    await setTarget(alice, "SLACK", SLACK_URL);
    expect(JSON.stringify(db.client.webhookTarget!.rows)).not.toContain("SECRETTOKEN");
    const targets = await listTargets(alice);
    expect(targets).toEqual([
      { kind: "SLACK", configured: true, enabled: true, host: "hooks.slack.com" },
      { kind: "TEAMS", configured: false, enabled: false, host: null },
    ]);
    expect(await listTargets(bob)).toEqual([
      { kind: "SLACK", configured: false, enabled: false, host: null },
      { kind: "TEAMS", configured: false, enabled: false, host: null },
    ]);
  });

  it("shows a URL it can no longer decrypt as configured without a host", async () => {
    await setTarget(alice, "SLACK", SLACK_URL);
    db.client.webhookTarget!.rows[0]!.urlEnc = "v1.gone.a.b.c";
    expect((await listTargets(alice))[0]).toEqual({ kind: "SLACK", configured: true, enabled: true, host: null });
  });

  it("enables, disables and removes; toggling a missing target is NOT_FOUND", async () => {
    await expect(setTargetEnabled(alice, "SLACK", false)).rejects.toBeInstanceOf(NotFoundError);
    await setTarget(alice, "SLACK", SLACK_URL);
    await setTargetEnabled(alice, "SLACK", false);
    expect((await listTargets(alice))[0]!.enabled).toBe(false);
    await setTarget(alice, "SLACK", SLACK_URL); // saving again re-enables
    expect((await listTargets(alice))[0]!.enabled).toBe(true);
    await removeTarget(alice, "SLACK");
    expect((await listTargets(alice))[0]!.configured).toBe(false);
  });
});

describe("delivery (live)", () => {
  const message = { title: "Test", url: null };
  const send = () => deliver(alice, "alice", "SLACK", message, { action: "notification.test", target: "slack" });

  it("refuses an unconfigured or disabled target without calling out", async () => {
    expect(await send()).toEqual({ ok: false, code: "NOT_CONFIGURED" });
    await setTarget(alice, "SLACK", SLACK_URL);
    await setTargetEnabled(alice, "SLACK", false);
    expect(await send()).toEqual({ ok: false, code: "NOT_CONFIGURED" });
    expect(post).not.toHaveBeenCalled();
  });

  it("posts to the decrypted URL and audits success without the URL", async () => {
    await setTarget(alice, "SLACK", SLACK_URL);
    expect(await send()).toEqual({ ok: true });
    expect(post).toHaveBeenCalledWith("SLACK", SLACK_URL, message);
    expect(audit()).toEqual([expect.objectContaining({ userId: "alice", action: "notification.test", result: "SUCCESS", simulated: false })]);
    expect(JSON.stringify(audit())).not.toContain("SECRETTOKEN");
  });

  it.each([
    [new WebhookDeliveryError("HTTP_500"), "HTTP_500"],
    [new Error("socket hang up"), "NETWORK"],
  ])("audits a failed post with its code (%s)", async (err, code) => {
    await setTarget(alice, "SLACK", SLACK_URL);
    post.mockRejectedValueOnce(err);
    expect(await send()).toEqual({ ok: false, code });
    expect(audit()[0]).toMatchObject({ result: "FAILURE", errorCode: code });
  });

  it("does not post when the stored URL cannot be decrypted", async () => {
    await setTarget(alice, "SLACK", SLACK_URL);
    db.client.webhookTarget!.rows[0]!.urlEnc = "v1.gone.a.b.c";
    expect(await send()).toEqual({ ok: false, code: "UNREADABLE_URL" });
    expect(post).not.toHaveBeenCalled();
  });
});

describe("webhook notifications on new events (live)", () => {
  beforeEach(async () => {
    await setTarget(alice, "SLACK", SLACK_URL);
    await setPref(alice, "APPROVED", "slack", true);
    await setPref(alice, "READY_TO_MERGE", "slack", true);
    await observe(alice, []); // baseline
  });

  it("sends each event to Slack once, even across observations", async () => {
    await observe(alice, [own(1)]);
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    delete (globalThis as Record<string, unknown>).__prccNotifySnapshots;
    await observe(alice, []);
    await observe(alice, [own(1)]); // the same events again: already claimed
    await new Promise((r) => setTimeout(r, 20));
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("sends at most ten messages per observation, then one digest for the rest", async () => {
    await observe(alice, [1, 2, 3, 4, 5, 6, 7].map((n) => own(n))); // 14 events
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(11));
    expect(post.mock.calls.at(-1)![2]).toEqual({ title: "BranchOps: 4 more notifications, see the notification centre", url: null });
  });

  it("words a digest of one remaining event in the singular", async () => {
    await setPref(alice, "READY_TO_MERGE", "slack", false); // one Slack event per PR
    await observe(alice, Array.from({ length: 11 }, (_, i) => own(i + 1)));
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(11));
    expect(post.mock.calls.at(-1)![2]).toEqual({ title: "BranchOps: 1 more notification, see the notification centre", url: null });
  });

  it("still sends to Slack when every event's in-app preference is off", async () => {
    await setPref(alice, "APPROVED", "inApp", false);
    await setPref(alice, "READY_TO_MERGE", "inApp", false);
    await observe(alice, [own(1)]);
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect((await listNotifications(alice)).items).toEqual([]);
  });

  it("stops the burst on a 429 without a digest, and never re-sends the dropped events", async () => {
    post.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new WebhookDeliveryError("HTTP_429"));
    await observe(alice, [own(1), own(2)]); // 4 events
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 20));
    expect(post).toHaveBeenCalledTimes(2);
    expect(db.client.idempotencyKey!.rows.every((r) => r.status === "COMPLETED")).toBe(true);
  });

  it("does not send to a disabled target", async () => {
    await setTargetEnabled(alice, "SLACK", false);
    await observe(alice, [own(1)]);
    await new Promise((r) => setTimeout(r, 20));
    expect(post).not.toHaveBeenCalled();
    expect((await listNotifications(alice)).items).toHaveLength(2); // in-app still recorded
  });
});
