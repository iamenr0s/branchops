import { describe, expect, it } from "vitest";
import { ADDRESS_POLICY, recordFailure, retryAfterMs, type ThrottleState } from "@/lib/auth/lockout";

const t0 = new Date("2026-12-04T10:00:00Z");
const at = (ms: number) => new Date(t0.getTime() + ms);

function fail(times: number, start: ThrottleState | null = null, now = t0): ThrottleState | null {
  let state = start;
  for (let i = 0; i < times; i++) state = recordFailure(state, ADDRESS_POLICY, now);
  return state;
}

describe("admin login lockout", () => {
  it("does not lock before the limit", () => {
    const state = fail(ADDRESS_POLICY.maxFailures - 1);
    expect(state?.failures).toBe(4);
    expect(retryAfterMs(state, t0)).toBe(0);
  });

  it("locks for 30 s at the limit, then doubles each lockout up to 15 min", () => {
    let state = fail(5);
    expect(retryAfterMs(state, t0)).toBe(30_000);
    expect(retryAfterMs(state, at(30_000))).toBe(0);
    state = fail(5, state);
    expect(retryAfterMs(state, t0)).toBe(60_000);
    for (let i = 0; i < 10; i++) state = fail(5, state);
    expect(retryAfterMs(state, t0)).toBe(15 * 60_000);
  });

  it("forgets failures older than the window", () => {
    const state = fail(4);
    const later = recordFailure(state, ADDRESS_POLICY, at(ADDRESS_POLICY.windowMs + 1));
    expect(later.failures).toBe(1);
    expect(retryAfterMs(later, at(ADDRESS_POLICY.windowMs + 1))).toBe(0);
  });

  it("treats no state as not locked", () => {
    expect(retryAfterMs(null, t0)).toBe(0);
  });
});
