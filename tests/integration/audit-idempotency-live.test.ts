import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RequestContext } from "@/server/context";
import { listAudit, writeAudit } from "@/server/services/audit";
import { beginIdempotent, completeIdempotent, releaseIdempotent, requestHash } from "@/server/services/idempotency";
import type { createMemoryPrisma } from "../fixtures/memory-prisma";

const db = vi.hoisted(() => ({ client: null as unknown as ReturnType<typeof createMemoryPrisma> }));
vi.mock("@/server/db/prisma", async () => {
  const { createMemoryPrisma: create, SERVICE_MODELS } = await import("../fixtures/memory-prisma");
  db.client = create(SERVICE_MODELS);
  return { prisma: db.client };
});

const alice = { mode: "github", userId: "alice" } as RequestContext;
const bob = { mode: "github", userId: "bob" } as RequestContext;

beforeEach(() => {
  db.client.reset();
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("audit log (live)", () => {
  it("stores entries as not simulated and lists only the caller's own, newest first", async () => {
    await writeAudit(alice, { actor: "alice", action: "pr.merge", target: "acme/web#1", result: "SUCCESS" });
    vi.setSystemTime(Date.now() + 1000);
    await writeAudit(alice, { actor: "alice", action: "pr.close", target: "acme/web#2", result: "FAILURE", errorCode: "FORBIDDEN" });
    await writeAudit(bob, { actor: "bob", action: "pr.merge", target: "acme/api#3", result: "SUCCESS" });

    const list = await listAudit(alice);
    expect(list.map((e) => e.action)).toEqual(["pr.close", "pr.merge"]);
    expect(list[0]).toMatchObject({ target: "acme/web#2", result: "FAILURE", errorCode: "FORBIDDEN", simulated: false });
    expect(list[0]!.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(await listAudit(alice, 1)).toHaveLength(1);
    expect((await listAudit(bob)).map((e) => e.actor)).toEqual(["bob"]);
  });
});

describe("idempotency keys (live)", () => {
  const hash = requestHash({ action: "close" });

  it("claims a new key, reports it in progress, then replays the stored result", async () => {
    expect(await beginIdempotent(alice, "k1", "pr.close", hash)).toEqual({ status: "new" });
    expect(await beginIdempotent(alice, "k1", "pr.close", hash)).toEqual({ status: "in-progress" });
    await completeIdempotent(alice, "k1", { ok: true, message: "Closed" });
    expect(await beginIdempotent(alice, "k1", "pr.close", hash)).toEqual({ status: "completed", result: { ok: true, message: "Closed" } });
  });

  it("refuses the same key for a different request", async () => {
    await beginIdempotent(alice, "k1", "pr.close", hash);
    expect(await beginIdempotent(alice, "k1", "pr.close", requestHash({ action: "merge" }))).toEqual({ status: "mismatch" });
  });

  it("keeps keys per user", async () => {
    await beginIdempotent(alice, "k1", "pr.close", hash);
    expect(await beginIdempotent(bob, "k1", "pr.close", hash)).toEqual({ status: "new" });
  });

  it("releases only a pending key, so a finished result is never forgotten", async () => {
    await beginIdempotent(alice, "pending", "pr.close", hash);
    await releaseIdempotent(alice, "pending");
    expect(await beginIdempotent(alice, "pending", "pr.close", hash)).toEqual({ status: "new" });

    await beginIdempotent(alice, "done", "pr.close", hash);
    await completeIdempotent(alice, "done", "result");
    await releaseIdempotent(alice, "done");
    expect(await beginIdempotent(alice, "done", "pr.close", hash)).toEqual({ status: "completed", result: "result" });
  });

  it("cleans up the user's expired keys after a completion", async () => {
    await beginIdempotent(alice, "old", "pr.close", hash);
    await beginIdempotent(bob, "old", "pr.close", hash);
    vi.setSystemTime(Date.now() + 25 * 60 * 60_000);
    await beginIdempotent(alice, "new", "pr.close", hash);
    await completeIdempotent(alice, "new", null);
    expect(db.client.idempotencyKey!.rows.map((r) => `${r.userId}:${r.key}`).sort()).toEqual(["alice:new", "bob:old"]);
  });

  it("rethrows database errors other than a duplicate key", async () => {
    vi.spyOn(db.client.idempotencyKey!, "create").mockRejectedValueOnce(new Error("connection lost"));
    await expect(beginIdempotent(alice, "k1", "pr.close", hash)).rejects.toThrow("connection lost");
  });

  it("treats a key deleted between the insert and the read as in progress", async () => {
    await beginIdempotent(alice, "k1", "pr.close", hash);
    vi.spyOn(db.client.idempotencyKey!, "findUnique").mockResolvedValueOnce(null);
    expect(await beginIdempotent(alice, "k1", "pr.close", hash)).toEqual({ status: "in-progress" });
  });
});
