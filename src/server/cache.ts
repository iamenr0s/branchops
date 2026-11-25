import "server-only";
import type { PullRequest } from "@/types/pr";

// Per-user server cache of the PR working set. Webhooks invalidate by repository; the polling job
// refreshes entries of recently active users. Per user (never shared) so data stays isolated.

export const PR_CACHE_TTL_MS = 60_000;
const ACTIVE_WINDOW_MS = 30 * 60_000;

interface Entry {
  pulls: PullRequest[];
  repos: Set<string>;
  fetchedAt: number;
  lastAccess: number;
}

const g = globalThis as unknown as { __prccPrCache?: Map<string, Entry>; __prccPrLoading?: Map<string, Promise<PullRequest[]>> };
const entries = (g.__prccPrCache ??= new Map());
const loading = (g.__prccPrLoading ??= new Map());

export async function cachedPulls(userId: string, load: () => Promise<{ pulls: PullRequest[]; repos: string[] }>, fresh = false): Promise<PullRequest[]> {
  const entry = entries.get(userId);
  const now = Date.now();
  // `fresh` reads come from the poller (manual refresh invalidates instead), so they must not extend activity.
  if (entry && !fresh) entry.lastAccess = now;
  if (!fresh && entry && now - entry.fetchedAt < PR_CACHE_TTL_MS) return entry.pulls;
  let pending = loading.get(userId);
  if (!pending) {
    pending = load()
      .then(({ pulls, repos }) => {
        entries.set(userId, { pulls, repos: new Set(repos.map((r) => r.toLowerCase())), fetchedAt: Date.now(), lastAccess: entry?.lastAccess ?? now });
        return pulls;
      })
      .finally(() => loading.delete(userId));
    loading.set(userId, pending);
  }
  return pending;
}

/** Marks every user's cached data that includes this repository as stale. */
export function invalidateRepository(fullName: string): number {
  let count = 0;
  for (const entry of entries.values()) {
    if (entry.repos.has(fullName.toLowerCase())) {
      entry.fetchedAt = 0;
      count++;
    }
  }
  return count;
}

export function invalidateUser(userId: string): void {
  const entry = entries.get(userId);
  if (entry) entry.fetchedAt = 0;
}

/** Drops everything cached for the user (sign-out): the poller stops using their tokens. */
export function forgetUser(userId: string): void {
  entries.delete(userId);
}

export function activeUserIds(now = Date.now()): string[] {
  return [...entries.entries()].filter(([, e]) => now - e.lastAccess < ACTIVE_WINDOW_MS).map(([id]) => id);
}
