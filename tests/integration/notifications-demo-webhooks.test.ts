import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotFoundError } from "@/lib/data-source/types";
import { demoAuditLog } from "@/server/services/audit";
import { deliver, listNotifications, listTargets, recordObservation, removeTarget, resetObservation, setPref, setTarget, setTargetEnabled } from "@/server/services/notifications";
import type { UserContext } from "@/server/services/pr-pipeline";
import type { PullRequest } from "@/types/pr";
import { prFixture, VIEWER } from "../fixtures/detail";

// Demo mode must behave like live mode for Slack and Teams, but simulated: nothing may leave the server.
const ctx = { mode: "demo" } as UserContext;
const g = globalThis as Record<string, unknown>;
const NOW = new Date("2026-11-21T10:00:00Z");
const me = { login: VIEWER, name: null, avatarUrl: null, isBot: false };
/** n of the viewer's own PRs, each approved and ready to merge (two events apiece on first observation). */
const ownPrs = (n: number): PullRequest[] => Array.from({ length: n }, (_, i) => prFixture({ id: `acme/web#${i + 1}`, number: i + 1, author: me }));
const observe = (prs: PullRequest[]) => recordObservation(ctx, VIEWER, prs, 14, NOW);
const target = async (kind: "SLACK" | "TEAMS") => (await listTargets(ctx)).find((t) => t.kind === kind);
const sent = () => demoAuditLog().filter((e) => e.action.startsWith("notification."));
const fetchSpy = vi.fn();

beforeEach(() => {
  for (const key of ["__prccDemoNotify", "__prccNotifySnapshots", "__prccDemoAudit", "__prccDemoIdem"]) delete g[key];
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => {
  expect(fetchSpy).not.toHaveBeenCalled(); // simulated: no request ever leaves the server
  vi.unstubAllGlobals();
});

describe("demo webhook targets", () => {
  it("are added, paused, resumed and removed, showing only the host", async () => {
    await setTarget(ctx, "SLACK", "https://hooks.slack.com/services/T0/B0/SECRET");
    expect(await target("SLACK")).toEqual({ kind: "SLACK", configured: true, enabled: true, host: "hooks.slack.com" });
    expect(await target("TEAMS")).toEqual({ kind: "TEAMS", configured: false, enabled: false, host: null });
    expect(JSON.stringify(await listTargets(ctx))).not.toContain("SECRET");

    await setTargetEnabled(ctx, "SLACK", false);
    expect(await target("SLACK")).toMatchObject({ configured: true, enabled: false });
    await setTargetEnabled(ctx, "SLACK", true);
    expect(await target("SLACK")).toMatchObject({ enabled: true });

    await removeTarget(ctx, "SLACK");
    expect(await target("SLACK")).toEqual({ kind: "SLACK", configured: false, enabled: false, host: null });
  });

  it("refuses to pause a target that does not exist", async () => {
    await expect(setTargetEnabled(ctx, "TEAMS", false)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("shows no host for a URL that cannot be parsed", async () => {
    await setTarget(ctx, "TEAMS", "not a url");
    expect(await target("TEAMS")).toMatchObject({ configured: true, host: "" });
  });
});

describe("demo delivery", () => {
  const message = { title: "Test from BranchOps", url: null };
  const audit = { action: "notification.test", target: "slack", event: "TEST" };

  it("is refused until the target is set up and enabled", async () => {
    expect(await deliver(ctx, VIEWER, "SLACK", message, audit)).toEqual({ ok: false, code: "NOT_CONFIGURED" });
    await setTarget(ctx, "SLACK", "https://hooks.slack.com/services/T0/B0/X");
    await setTargetEnabled(ctx, "SLACK", false);
    expect(await deliver(ctx, VIEWER, "SLACK", message, audit)).toEqual({ ok: false, code: "NOT_CONFIGURED" });
    expect(demoAuditLog()).toEqual([]);
  });

  it("is simulated and recorded in the audit log as simulated", async () => {
    await setTarget(ctx, "SLACK", "https://hooks.slack.com/services/T0/B0/X");
    expect(await deliver(ctx, VIEWER, "SLACK", message, audit)).toEqual({ ok: true });
    expect(demoAuditLog()[0]).toMatchObject({ actor: VIEWER, action: "notification.test", target: "slack", result: "SUCCESS", simulated: true, metadata: { kind: "slack", event: "TEST" } });
  });
});

describe("demo notifications on Slack and Teams", () => {
  it("go only to enabled targets whose preference is on, at most ten each, then one summary", async () => {
    await setTarget(ctx, "SLACK", "https://hooks.slack.com/services/T0/B0/X");
    await setTarget(ctx, "TEAMS", "https://example.webhook.office.com/x");
    await setPref(ctx, "APPROVED", "slack", true);
    await setPref(ctx, "READY_TO_MERGE", "slack", true);
    await setPref(ctx, "APPROVED", "teams", true);
    await setTargetEnabled(ctx, "TEAMS", false); // preference on, target paused

    expect(await observe(ownPrs(6))).toBe(12);
    await vi.waitFor(() => expect(sent()).toHaveLength(11)); // delivered in the background
    const slack = sent().filter((e) => e.action === "notification.slack");
    expect(slack).toHaveLength(11);
    expect(slack.filter((e) => e.target === "digest")).toHaveLength(1);
    expect(sent().every((e) => e.simulated)).toBe(true);
  });

  it("are not sent again when the same transitions are seen after a restart", async () => {
    await setTarget(ctx, "SLACK", "https://hooks.slack.com/services/T0/B0/X");
    await setPref(ctx, "APPROVED", "slack", true);
    await observe(ownPrs(1));
    await vi.waitFor(() => expect(sent()).toHaveLength(1));

    resetObservation("demo"); // as after a restart: the next observation re-derives the same events
    expect(await observe(ownPrs(1))).toBe(2);
    await new Promise((r) => setTimeout(r, 20));
    expect(sent()).toHaveLength(1);
    expect((await listNotifications(ctx)).items).toHaveLength(2); // and not stored twice in the centre
  });
});
