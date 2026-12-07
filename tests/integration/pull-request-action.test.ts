import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDemoDetail } from "@/lib/demo/details";
import type { DemoDataset } from "@/lib/demo/generator";
import { resetDemoStore } from "@/lib/demo/store";
import { runPullRequestAction } from "@/server/actions/pull-requests";
import { demoAuditLog, listAudit } from "@/server/services/audit";
import type { PullRequest } from "@/types/pr";

vi.mock("@/server/context", () => ({
  getRequestContext: async () => auth.ctx,
  UnauthenticatedError: class extends Error {},
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));

const auth = vi.hoisted(() => ({ ctx: { mode: "demo" } }));

let store: DemoDataset;
beforeEach(() => {
  store = resetDemoStore();
  auth.ctx = { mode: "demo" };
});

/** An open PR by someone else in a WRITE repo, with a viewer approval allowed. */
const reviewable = (): PullRequest =>
  store.pullRequests.find((p) => p.state === "OPEN" && p.author.login !== store.viewer.login && p.repoFullName === "nimbus-labs/data-pipeline")!;

/** Audit entries written since `mark` (the log is newest-first). */
const auditSince = (mark: number) => demoAuditLog().slice(0, demoAuditLog().length - mark);

describe("runPullRequestAction (demo)", () => {
  it("requires sign-in and writes nothing", async () => {
    auth.ctx = { mode: "anonymous" };
    const mark = demoAuditLog().length;
    expect(await runPullRequestAction({ prId: reviewable().id, action: { type: "close" }, idempotencyKey: randomUUID() })).toEqual({ ok: false, error: "Sign in required" });
    expect(auditSince(mark)).toEqual([]);
  });

  it("audits who was assigned and unassigned, by login only", async () => {
    const pr = reviewable();
    const [who] = getDemoDetail(store, pr.id).assignableUsers.filter((l) => !pr.assignees.includes(l));
    const mark = demoAuditLog().length;
    const res = await runPullRequestAction({ prId: pr.id, action: { type: "setAssignees", add: [who], remove: [] }, idempotencyKey: randomUUID() });
    expect(res.ok).toBe(true);
    expect(auditSince(mark)[0]).toMatchObject({ action: "pull_request.setAssignees", result: "SUCCESS", metadata: { add: who, remove: "" } });
  });

  it.each([
    ["bad prId", { prId: "not a pr", action: { type: "close" }, idempotencyKey: randomUUID() }],
    ["bad uuid", { prId: "acme/web#1", action: { type: "close" }, idempotencyKey: "123" }],
    ["unknown action", { prId: "acme/web#1", action: { type: "delete" }, idempotencyKey: randomUUID() }],
    ["missing input", undefined],
  ])("rejects invalid input: %s", async (_name, input) => {
    const res = await runPullRequestAction(input);
    expect(res.ok).toBe(false);
  });

  it("approves, simulated, and replays a duplicate key without a second review", async () => {
    const pr = reviewable();
    const reviews = getDemoDetail(store, pr.id).reviews.length;
    const input = { prId: pr.id, action: { type: "review", event: "APPROVE", body: "" }, idempotencyKey: randomUUID() };
    const first = await runPullRequestAction(input);
    expect(first).toMatchObject({ ok: true, simulated: true, data: { message: "Approved" } });
    const second = await runPullRequestAction(input);
    expect(second).toBe(first);
    expect(getDemoDetail(store, pr.id).reviews).toHaveLength(reviews + 1);
  });

  it("refuses the same key for a different action", async () => {
    const pr = reviewable();
    const key = randomUUID();
    expect((await runPullRequestAction({ prId: pr.id, action: { type: "comment", body: "one" }, idempotencyKey: key })).ok).toBe(true);
    const res = await runPullRequestAction({ prId: pr.id, action: { type: "comment", body: "two" }, idempotencyKey: key });
    expect(res).toEqual({ ok: false, error: "Duplicate request key for a different action." });
  });

  it("returns the eligibility reason and releases the key", async () => {
    const pr = reviewable();
    const key = randomUUID();
    const action = { type: "setLabels", add: ["no-such-label"], remove: [] };
    const res = await runPullRequestAction({ prId: pr.id, action, idempotencyKey: key });
    expect(res).toEqual({ ok: false, error: 'Label "no-such-label" does not exist in this repository' });
    // Same key, same request, now valid state: a real label exists, so a retry with the same intent works.
    store.pullRequests[0]!.labels.push({ name: "no-such-label", color: "ffffff" });
    const retry = await runPullRequestAction({ prId: pr.id, action, idempotencyKey: key });
    expect(retry).toMatchObject({ ok: true, simulated: true });
  });

  it("returns NOT_FOUND-style errors for unknown PRs", async () => {
    const res = await runPullRequestAction({ prId: "nobody/nothing#1", action: { type: "close" }, idempotencyKey: randomUUID() });
    expect(res).toEqual({ ok: false, error: "Pull request was not found or is not accessible" });
  });

  it("writes simulated audit entries without review or comment bodies", async () => {
    const pr = reviewable();
    const mark = demoAuditLog().length;
    const secret = "SECRET-BODY-TEXT-do-not-log";
    await runPullRequestAction({ prId: pr.id, action: { type: "review", event: "REQUEST_CHANGES", body: secret }, idempotencyKey: randomUUID() });
    await runPullRequestAction({ prId: pr.id, action: { type: "comment", body: secret }, idempotencyKey: randomUUID() });
    await runPullRequestAction({ prId: pr.id, action: { type: "reopen" }, idempotencyKey: randomUUID() });

    const entries = auditSince(mark);
    expect(entries.map((e) => [e.action, e.result])).toEqual([
      ["pull_request.reopen", "REJECTED"],
      ["pull_request.comment", "SUCCESS"],
      ["pull_request.review", "SUCCESS"],
    ]);
    for (const e of entries) {
      expect(e).toMatchObject({ simulated: true, actor: store.viewer.login, target: pr.id });
      expect(JSON.stringify(e)).not.toContain(secret);
    }
    expect(entries[0]).toMatchObject({ errorCode: "NOT_ELIGIBLE" });
    expect(entries[2]!.metadata).toEqual({ event: "REQUEST_CHANGES", hasBody: true });
  });

  it("lists demo audit entries on the audit log page, newest first and all labelled simulated", async () => {
    const pr = reviewable();
    await runPullRequestAction({ prId: pr.id, action: { type: "comment", body: "hi" }, idempotencyKey: randomUUID() });
    await runPullRequestAction({ prId: pr.id, action: { type: "reopen" }, idempotencyKey: randomUUID() });
    const list = await listAudit({ mode: "demo" });
    expect(list.slice(0, 2)).toEqual([
      expect.objectContaining({ id: "demo-0", action: "pull_request.reopen", result: "REJECTED", errorCode: "NOT_ELIGIBLE", simulated: true }),
      expect.objectContaining({ id: "demo-1", action: "pull_request.comment", result: "SUCCESS", errorCode: null, simulated: true }),
    ]);
    expect(list.every((e) => e.simulated)).toBe(true);
    expect(await listAudit({ mode: "demo" }, 1)).toHaveLength(1);
  });
});

describe("runPullRequestAction after the write succeeded (security review)", () => {
  it("still reports success and keeps the key claimed when bookkeeping fails afterwards", async () => {
    const audit = await import("@/server/services/audit");
    const pr = reviewable();
    const key = randomUUID();
    const spy = vi.spyOn(audit, "writeAudit").mockRejectedValueOnce(new Error("db down"));
    const first = await runPullRequestAction({ prId: pr.id, action: { type: "comment", body: "once" }, idempotencyKey: key });
    expect(spy).toHaveBeenCalled(); // the failure really happened after the write
    spy.mockRestore();
    expect(first.ok).toBe(true);
    const count = getDemoDetail(store, pr.id).comments.filter((c) => c.body === "once").length;
    // A retry with the same key must not post again.
    await runPullRequestAction({ prId: pr.id, action: { type: "comment", body: "once" }, idempotencyKey: key });
    expect(getDemoDetail(store, pr.id).comments.filter((c) => c.body === "once").length).toBe(count);
  });

  it("rejects label names that would alter the REST path", async () => {
    const res = await runPullRequestAction({ prId: reviewable().id, action: { type: "setLabels", add: [], remove: [".."] }, idempotencyKey: randomUUID() });
    expect(res).toEqual({ ok: false, error: "Invalid label name" });
  });
});
