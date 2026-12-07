import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDemoDetail } from "@/lib/demo/details";
import type { DemoDataset } from "@/lib/demo/generator";
import { resetDemoStore } from "@/lib/demo/store";
import { checkAction } from "@/lib/pr/eligibility";
import { previewBulkAction, runBulkAction } from "@/server/actions/bulk";
import { demoAuditLog } from "@/server/services/audit";
import type { PullRequestAction } from "@/types/pr-detail";

const auth = vi.hoisted(() => ({ ctx: { mode: "demo" } as { mode: string } }));
vi.mock("@/server/context", () => ({
  getRequestContext: async () => auth.ctx,
  UnauthenticatedError: class extends Error {},
}));
// The live source needs GitHub credentials; the bulk lock is what the GitHub-mode tests exercise.
vi.mock("@/lib/data-source/factory", async () => {
  const { DemoDataSource } = await import("@/lib/demo/data-source");
  return { getDataSource: async () => new DemoDataSource() };
});
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));

let store: DemoDataset;
beforeEach(() => {
  store = resetDemoStore();
  auth.ctx = { mode: "demo" };
});

const merge: PullRequestAction = { type: "merge", method: "SQUASH" };
const close: PullRequestAction = { type: "close" };
const open = () => store.pullRequests.filter((p) => p.state === "OPEN");
const verdict = (id: string, action: PullRequestAction) => checkAction(getDemoDetail(store, id), store.viewer.login, action);
const auditSince = (mark: number) => demoAuditLog().slice(0, demoAuditLog().length - mark);
const items = (ids: string[]) => ids.map((prId) => ({ prId, idempotencyKey: randomUUID() }));

describe("previewBulkAction (demo)", () => {
  it("returns per-PR eligibility with reasons", async () => {
    const eligible = open().find((p) => verdict(p.id, merge).allowed)!;
    const conflicting = open().find((p) => p.mergeable === "CONFLICTING" && !p.isDraft)!;
    expect(eligible).toBeDefined();
    expect(conflicting).toBeDefined();
    const res = await previewBulkAction({ action: merge, prIds: [eligible.id, conflicting.id, "nobody/nothing#1"] });
    if (!res.ok) throw new Error(res.error);
    expect(res.simulated).toBe(true);
    expect(res.data[0]).toEqual({ prId: eligible.id, title: eligible.title, eligible: true, reason: null });
    expect(res.data[1]).toMatchObject({ prId: conflicting.id, eligible: false });
    expect(res.data[1]!.reason).toBeTruthy();
    expect(res.data[2]).toMatchObject({ prId: "nobody/nothing#1", eligible: false, reason: "Pull request was not found or is not accessible" });
  });

  it("rejects actions not available in bulk", async () => {
    const res = await previewBulkAction({ action: { type: "comment", body: "x" }, prIds: [open()[0]!.id] });
    expect(res).toEqual({ ok: false, error: "This action is not available in bulk" });
  });
});

describe("runBulkAction (demo)", () => {
  it("returns one result per item and writes simulated bulk audit entries", async () => {
    const eligible = open().find((p) => verdict(p.id, merge).allowed)!;
    const conflicting = open().find((p) => p.mergeable === "CONFLICTING" && !p.isDraft)!;
    const mark = demoAuditLog().length;
    const res = await runBulkAction({ action: merge, items: items([eligible.id, conflicting.id]) });
    if (!res.ok) throw new Error(res.error);
    expect(res.simulated).toBe(true);
    expect(res.data.map((r) => [r.prId, r.ok])).toEqual([
      [eligible.id, true],
      [conflicting.id, false],
    ]);
    expect(store.pullRequests.find((p) => p.id === eligible.id)!.state).toBe("MERGED");
    expect(store.pullRequests.find((p) => p.id === conflicting.id)!.state).toBe("OPEN");
    const entries = auditSince(mark);
    expect(entries.map((e) => [e.target, e.result])).toEqual([
      [conflicting.id, "REJECTED"],
      [eligible.id, "SUCCESS"],
    ]);
    for (const e of entries) expect(e).toMatchObject({ simulated: true, action: "pull_request.merge", metadata: { bulk: true, method: "SQUASH" } });
  });

  it("replaying the same items does not repeat writes", async () => {
    const targets = open().filter((p) => verdict(p.id, close).allowed).slice(0, 2);
    expect(targets).toHaveLength(2);
    const batch = items(targets.map((p) => p.id));
    const mark = demoAuditLog().length;
    const first = await runBulkAction({ action: close, items: batch });
    expect(first.ok && first.data.every((r) => r.ok)).toBe(true);
    const timeline = targets.map((p) => getDemoDetail(store, p.id).timeline.length);
    const second = await runBulkAction({ action: close, items: batch });
    expect(second).toEqual(first);
    expect(auditSince(mark)).toHaveLength(2);
    expect(targets.map((p) => getDemoDetail(store, p.id).timeline.length)).toEqual(timeline);
  });

  it("reports an item that became ineligible after preview as a failure without executing it", async () => {
    const [a, b] = open().filter((p) => verdict(p.id, close).allowed);
    const preview = await previewBulkAction({ action: close, prIds: [a!.id, b!.id] });
    expect(preview.ok && preview.data.every((i) => i.eligible)).toBe(true);
    // Someone else closes `b` in the meantime.
    const pr = store.pullRequests.find((p) => p.id === b!.id)!;
    pr.state = "CLOSED";
    pr.closedAt = new Date().toISOString();
    const mark = demoAuditLog().length;
    const res = await runBulkAction({ action: close, items: items([a!.id, b!.id]) });
    if (!res.ok) throw new Error(res.error);
    expect(res.data[0]).toMatchObject({ prId: a!.id, ok: true });
    expect(res.data[1]).toMatchObject({ prId: b!.id, ok: false });
    expect(auditSince(mark).map((e) => e.result)).toEqual(["REJECTED", "SUCCESS"]);
  });

  it("rejects duplicate PRs in one run", async () => {
    const id = open()[0]!.id;
    const res = await runBulkAction({ action: close, items: [{ prId: id, idempotencyKey: randomUUID() }, { prId: id, idempotencyKey: randomUUID() }] });
    expect(res).toEqual({ ok: false, error: "Duplicate pull requests" });
  });
});

describe("bulk safeguards", () => {
  it("refuses a second bulk run while one is in progress, and allows one once it has finished", async () => {
    const ids = open().slice(0, 3).map((p) => p.id);
    const mark = demoAuditLog().length;
    const [first, second] = await Promise.all([runBulkAction({ action: close, items: items(ids) }), runBulkAction({ action: close, items: items(ids) })]);
    expect(first.ok).toBe(true);
    expect(second).toEqual({ ok: false, error: "Another bulk operation is still running. Wait for it to finish." });
    expect(auditSince(mark).filter((e) => e.action === "pull_request.close")).toHaveLength(ids.length); // only the first run wrote

    const preview = await previewBulkAction({ action: close, prIds: ids });
    expect(preview.ok).toBe(true);
  });

  it("locks bulk runs per signed-in user, not across users", async () => {
    const ids = open().slice(0, 2).map((p) => p.id);
    const as = (userId: string) => {
      auth.ctx = { mode: "github", userId } as typeof auth.ctx;
      return previewBulkAction({ action: close, prIds: ids });
    };
    const [alice, bob, aliceAgain] = await Promise.all([as("user-a"), as("user-b"), as("user-a")]);
    expect(alice.ok).toBe(true);
    expect(bob.ok).toBe(true);
    expect(aliceAgain).toEqual({ ok: false, error: "Another bulk operation is still running. Wait for it to finish." });
    expect((await as("user-a")).ok).toBe(true); // released once the first preview finished
  });

  it("requires sign-in for preview and run", async () => {
    auth.ctx = { mode: "anonymous" };
    const ids = [open()[0]!.id];
    expect(await previewBulkAction({ action: close, prIds: ids })).toEqual({ ok: false, error: "Sign in required" });
    expect(await runBulkAction({ action: close, items: items(ids) })).toEqual({ ok: false, error: "Sign in required" });
  });
});
