// Pure retry policy for GitHub requests (no I/O; unit-tested).
// Follows GitHub's guidance: honour retry-after; if the primary limit is exhausted wait until x-ratelimit-reset;
// otherwise back off exponentially. Waits longer than `maxWaitMs` are not retried in-request: the caller
// surfaces RATE_LIMITED with the wait time instead of holding the request open.

export type Headers = Record<string, string | number | undefined>;

export interface RetryInput {
  attempt: number; // 0 for the first retry
  status: number | null; // null = network error
  headers: Headers;
  nowMs: number;
  random: () => number;
}

export interface RetryDecision {
  retry: boolean;
  delayMs: number;
  rateLimited: boolean;
}

export const MAX_RETRIES = 3;
export const MAX_WAIT_MS = 20_000;
const BASE_MS = 500;

const num = (v: string | number | undefined) => (v === undefined || v === "" ? undefined : Number(v));

export function isRateLimitResponse(status: number | null, headers: Headers): boolean {
  if (status === 429) return true;
  if (status !== 403) return false;
  return num(headers["retry-after"]) !== undefined || num(headers["x-ratelimit-remaining"]) === 0;
}

export function decideRetry({ attempt, status, headers, nowMs, random }: RetryInput): RetryDecision {
  const rateLimited = isRateLimitResponse(status, headers);
  const transient = status === null || (status !== null && status >= 500);
  if (attempt >= MAX_RETRIES || (!rateLimited && !transient)) return { retry: false, delayMs: 0, rateLimited };

  let delayMs: number;
  const retryAfter = num(headers["retry-after"]);
  const reset = num(headers["x-ratelimit-reset"]);
  if (rateLimited && retryAfter !== undefined) delayMs = retryAfter * 1000;
  else if (rateLimited && num(headers["x-ratelimit-remaining"]) === 0 && reset !== undefined) delayMs = Math.max(0, reset * 1000 - nowMs) + 1000;
  else if (rateLimited) delayMs = 60_000; // secondary limit without guidance: GitHub says wait at least a minute
  else delayMs = Math.round(random() * BASE_MS * 2 ** attempt) + BASE_MS; // full jitter

  return delayMs > MAX_WAIT_MS ? { retry: false, delayMs, rateLimited } : { retry: true, delayMs, rateLimited };
}
