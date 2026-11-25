import "server-only";
import type { Headers } from "@/lib/github/backoff";

export interface RateLimitSnapshot {
  resource: string;
  limit: number;
  remaining: number;
  resetAt: string;
  observedAt: string;
}

// Latest snapshot per credential owner (e.g. "account:<id>", "installation:<id>"), never per raw token.
const snapshots = new Map<string, RateLimitSnapshot>();

export function recordRateLimit(owner: string, headers: Headers): void {
  const limit = Number(headers["x-ratelimit-limit"]);
  const remaining = Number(headers["x-ratelimit-remaining"]);
  const reset = Number(headers["x-ratelimit-reset"]);
  if (!Number.isFinite(limit) || !Number.isFinite(remaining) || !Number.isFinite(reset)) return;
  snapshots.set(owner, {
    resource: String(headers["x-ratelimit-resource"] ?? "core"),
    limit,
    remaining,
    resetAt: new Date(reset * 1000).toISOString(),
    observedAt: new Date().toISOString(),
  });
}

export function getRateLimit(owner: string): RateLimitSnapshot | null {
  return snapshots.get(owner) ?? null;
}
