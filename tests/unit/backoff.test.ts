import { describe, expect, it } from "vitest";
import { decideRetry, isRateLimitResponse, MAX_RETRIES, MAX_WAIT_MS } from "@/lib/github/backoff";

const nowMs = 1_700_000_000_000;
const base = { attempt: 0, headers: {}, nowMs, random: () => 0.5 };

describe("decideRetry", () => {
  it("retries 5xx and network errors with jittered exponential delay", () => {
    expect(decideRetry({ ...base, status: 502 })).toEqual({ retry: true, delayMs: 750, rateLimited: false });
    expect(decideRetry({ ...base, status: null, attempt: 2 })).toEqual({ retry: true, delayMs: 1500, rateLimited: false });
    expect(decideRetry({ ...base, status: 500, random: () => 0 }).delayMs).toBe(500);
    expect(decideRetry({ ...base, status: 500, random: () => 1, attempt: 1 }).delayMs).toBe(1500);
  });

  it.each([404, 422, 400, 401])("does not retry %i", (status) => {
    expect(decideRetry({ ...base, status }).retry).toBe(false);
  });

  it("does not retry a plain 403 without rate-limit headers", () => {
    expect(decideRetry({ ...base, status: 403, headers: { "x-ratelimit-remaining": "12" } })).toEqual({ retry: false, delayMs: 0, rateLimited: false });
  });

  it.each([429, 403])("honours retry-after on %i", (status) => {
    expect(decideRetry({ ...base, status, headers: { "retry-after": "3" } })).toEqual({ retry: true, delayMs: 3000, rateLimited: true });
  });

  it("waits until x-ratelimit-reset plus one second when the primary limit is exhausted", () => {
    const reset = nowMs / 1000 + 5;
    const d = decideRetry({ ...base, status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset) } });
    expect(d).toEqual({ retry: true, delayMs: 6000, rateLimited: true });
  });

  it("refuses waits above MAX_WAIT_MS but reports rate limiting", () => {
    const d = decideRetry({ ...base, status: 429, headers: { "retry-after": String(MAX_WAIT_MS / 1000 + 1) } });
    expect(d.retry).toBe(false);
    expect(d.rateLimited).toBe(true);
    expect(d.delayMs).toBeGreaterThan(MAX_WAIT_MS);
  });

  it("waits a minute on a secondary limit that gives no retry-after or reset, which is too long to retry", () => {
    expect(decideRetry({ ...base, status: 429 })).toEqual({ retry: false, delayMs: 60_000, rateLimited: true });
  });

  it("stops after MAX_RETRIES", () => {
    expect(decideRetry({ ...base, status: 503, attempt: MAX_RETRIES - 1 }).retry).toBe(true);
    expect(decideRetry({ ...base, status: 503, attempt: MAX_RETRIES }).retry).toBe(false);
  });
});

describe("isRateLimitResponse", () => {
  it("classifies responses", () => {
    expect(isRateLimitResponse(429, {})).toBe(true);
    expect(isRateLimitResponse(403, { "retry-after": 1 })).toBe(true);
    expect(isRateLimitResponse(403, { "x-ratelimit-remaining": "0" })).toBe(true);
    expect(isRateLimitResponse(403, {})).toBe(false);
    expect(isRateLimitResponse(500, { "retry-after": 1 })).toBe(false);
    expect(isRateLimitResponse(null, {})).toBe(false);
  });
});
