import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activeUserIds, cachedPulls, forgetUser, invalidateRepository, invalidateUser, PR_CACHE_TTL_MS } from "@/server/cache";
import type { PullRequest } from "@/types/pr";

const g = globalThis as unknown as { __prccPrCache: Map<string, unknown>; __prccPrLoading: Map<string, unknown> };
const pulls = (tag: string) => [{ id: tag }] as unknown as PullRequest[];
const loader = (tag: string, repos: string[]) => vi.fn(async () => ({ pulls: pulls(tag), repos }));

beforeEach(() => {
  g.__prccPrCache.clear();
  g.__prccPrLoading.clear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-25T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("server PR cache", () => {
  it("serves from cache within the TTL and reloads after it", async () => {
    const load = loader("a", ["acme/web"]);
    await cachedPulls("u1", load);
    expect(await cachedPulls("u1", load)).toEqual(pulls("a"));
    expect(load).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(PR_CACHE_TTL_MS);
    await cachedPulls("u1", load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("reloads when fresh is set", async () => {
    const load = loader("a", []);
    await cachedPulls("u1", load);
    await cachedPulls("u1", load, true);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("shares one load between concurrent calls", async () => {
    const load = loader("a", []);
    const [x, y] = await Promise.all([cachedPulls("u1", load), cachedPulls("u1", load, true)]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(x).toBe(y);
  });

  it("invalidates by repository (case-insensitive) only for users that include it", async () => {
    const l1 = loader("u1", ["Acme/Web"]);
    const l2 = loader("u2", ["acme/api"]);
    await cachedPulls("u1", l1);
    await cachedPulls("u2", l2);
    expect(invalidateRepository("ACME/web")).toBe(1);
    await cachedPulls("u1", l1);
    await cachedPulls("u2", l2);
    expect(l1).toHaveBeenCalledTimes(2);
    expect(l2).toHaveBeenCalledTimes(1);
    expect(invalidateRepository("nobody/none")).toBe(0);
  });

  it("isolates users", async () => {
    await cachedPulls("u1", loader("one", []));
    const l2 = loader("two", []);
    expect(await cachedPulls("u2", l2)).toEqual(pulls("two"));
    expect(await cachedPulls("u1", loader("other", []))).toEqual(pulls("one"));
    invalidateUser("u2");
    await cachedPulls("u2", l2);
    expect(l2).toHaveBeenCalledTimes(2);
    expect(await cachedPulls("u1", loader("other", []))).toEqual(pulls("one"));
  });

  it("lists users active in the last 30 minutes", async () => {
    await cachedPulls("old", loader("o", []));
    vi.advanceTimersByTime(29 * 60_000);
    await cachedPulls("new", loader("n", []));
    expect(activeUserIds().sort()).toEqual(["new", "old"]);
    vi.advanceTimersByTime(2 * 60_000);
    expect(activeUserIds()).toEqual(["new"]);
  });
});

describe("background refresh does not keep users active (security review M1)", () => {
  it("fresh (poller) reads do not extend the activity window", async () => {
    const load = loader("a", []);
    await cachedPulls("u1", load);
    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(10 * 60_000);
      await cachedPulls("u1", load, true);
    }
    expect(activeUserIds()).toEqual([]);
  });

  it("forgetUser drops the user so the poller stops", async () => {
    await cachedPulls("u1", loader("a", []));
    forgetUser("u1");
    expect(activeUserIds()).toEqual([]);
  });
});
