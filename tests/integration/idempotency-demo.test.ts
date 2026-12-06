import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RequestContext } from "@/server/context";
import { beginIdempotent, completeIdempotent, releaseIdempotent, requestHash } from "@/server/services/idempotency";

// Demo mode has no database: keys live in memory, so they must still stop duplicates, expire and stay bounded.
const ctx = { mode: "demo" } as RequestContext;
const g = globalThis as Record<string, unknown>;
const hash = requestHash({ prId: "acme/web#1", action: { type: "close" } });
const begin = (key: string, h = hash) => beginIdempotent<string>(ctx, key, "close", h);
const DAY = 24 * 60 * 60_000;

beforeEach(() => {
  delete g.__prccDemoIdem;
  vi.useFakeTimers({ now: new Date("2026-12-01T00:00:00Z"), toFake: ["Date"] });
});
afterEach(() => vi.useRealTimers());

describe("idempotency keys (demo)", () => {
  it("claims a new key, reports it in progress, then replays the stored result", async () => {
    expect(await begin("k1")).toEqual({ status: "new" });
    expect(await begin("k1")).toEqual({ status: "in-progress" });
    await completeIdempotent(ctx, "k1", "merged");
    expect(await begin("k1")).toEqual({ status: "completed", result: "merged" });
  });

  it("refuses the same key for a different request", async () => {
    await begin("k1");
    expect(await begin("k1", requestHash({ prId: "acme/web#2", action: { type: "close" } }))).toEqual({ status: "mismatch" });
  });

  it("lets a released key be claimed again, and ignores completing a key it does not hold", async () => {
    await begin("k1");
    await releaseIdempotent(ctx, "k1");
    expect(await begin("k1")).toEqual({ status: "new" });
    await completeIdempotent(ctx, "unknown", "x");
    expect(await begin("unknown")).toEqual({ status: "new" });
  });

  it("forgets keys after 24 hours", async () => {
    await begin("k1");
    await completeIdempotent(ctx, "k1", "merged");
    vi.setSystemTime(Date.now() + DAY);
    expect(await begin("k1")).toEqual({ status: "completed", result: "merged" });
    vi.setSystemTime(Date.now() + 1);
    expect(await begin("k1")).toEqual({ status: "new" });
  });

  it("keeps at most 1000 keys, dropping the oldest", async () => {
    for (let i = 0; i < 1001; i++) await begin(`k${i}`);
    expect((g.__prccDemoIdem as Map<string, unknown>).size).toBe(1000);
    expect(await begin("k1000")).toEqual({ status: "in-progress" });
    expect(await begin("k0")).toEqual({ status: "new" }); // the oldest was dropped
  });
});
