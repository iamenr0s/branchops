import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PRDataSource } from "@/lib/data-source/types";
import { GitHubError } from "@/lib/github/errors";
import { executePrAction, type UserContext } from "@/server/services/pr-pipeline";
import type { PullRequestAction } from "@/types/pr-detail";
import { detailFixture } from "../fixtures/detail";
import type { createMemoryPrisma } from "../fixtures/memory-prisma";

const m = vi.hoisted(() => ({ db: null as unknown as ReturnType<typeof createMemoryPrisma>, invalidate: vi.fn() }));
vi.mock("@/server/db/prisma", async () => {
  const { createMemoryPrisma: create, SERVICE_MODELS } = await import("../fixtures/memory-prisma");
  m.db = create(SERVICE_MODELS);
  return { prisma: m.db };
});
vi.mock("@/server/cache", () => ({ invalidateUser: m.invalidate }));

const ctx = { mode: "github", userId: "u1" } as UserContext;
const PR = "acme/web#42";
const request: PullRequestAction = { type: "requestReviewers", reviewers: ["carol", "dave"] };
const audit = () => m.db.auditLog!.rows;

function source(execute: () => Promise<unknown>): PRDataSource {
  const detail = detailFixture();
  return {
    mode: "github",
    getPullRequestDetail: vi.fn(async () => detail),
    executeAction: vi.fn(async () => {
      await execute();
      return { pr: detail.pr, message: "Requested reviews" };
    }),
  } as unknown as PRDataSource;
}

beforeEach(() => {
  m.db.reset();
  vi.clearAllMocks();
});

describe("executePrAction (live)", () => {
  it("drops the user's cached data after a write and audits it as a real, not simulated, action", async () => {
    const res = await executePrAction(ctx, source(async () => {}), "bob", PR, request, randomUUID());
    expect(res).toMatchObject({ ok: true, simulated: false });
    expect(m.invalidate).toHaveBeenCalledWith("u1");
    expect(audit()).toEqual([
      expect.objectContaining({ userId: "u1", actor: "bob", action: "pull_request.requestReviewers", target: PR, result: "SUCCESS", simulated: false, metadata: { reviewers: "carol,dave" } }),
    ]);
  });

  it("shows GitHub's safe message, records its code, and lets the same key be retried", async () => {
    const key = randomUUID();
    const err = new GitHubError("FORBIDDEN", 403, "Resource not accessible by integration, token ghu_secret");
    const res = await executePrAction(ctx, source(async () => Promise.reject(err)), "bob", PR, request, key);
    expect(res).toEqual({ ok: false, error: err.userMessage });
    expect(JSON.stringify(res)).not.toContain("ghu_secret");
    expect(audit()[0]).toMatchObject({ result: "FAILURE", errorCode: "FORBIDDEN" });
    expect(m.invalidate).not.toHaveBeenCalled();

    expect(await executePrAction(ctx, source(async () => {}), "bob", PR, request, key)).toMatchObject({ ok: true });
  });

  it("hides unexpected errors behind a fixed message", async () => {
    const res = await executePrAction(ctx, source(async () => Promise.reject(new Error("socket hang up at 10.0.0.5"))), "bob", PR, request, randomUUID());
    expect(res).toEqual({ ok: false, error: "The action failed. Nothing was changed." });
    expect(audit()[0]).toMatchObject({ result: "FAILURE", errorCode: "UNKNOWN" });
  });
});
