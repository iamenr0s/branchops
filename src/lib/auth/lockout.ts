/**
 * Admin login throttling (ADR-031). Pure: callers load and store the state.
 * Failures are counted per key (client address and username) inside a window; reaching the limit locks the key
 * for a period that doubles on each lockout (30 s up to 15 min). A successful login deletes the state.
 */
export interface ThrottleState {
  failures: number;
  windowStart: Date;
  lockLevel: number;
  lockedUntil: Date | null;
}

export interface ThrottlePolicy {
  maxFailures: number;
  windowMs: number;
}

const WINDOW_MS = 15 * 60_000;
export const ADDRESS_POLICY: ThrottlePolicy = { maxFailures: 5, windowMs: WINDOW_MS };
// Looser per username, so one address cannot lock the admin out as quickly as it can lock itself out.
export const USERNAME_POLICY: ThrottlePolicy = { maxFailures: 20, windowMs: WINDOW_MS };

const BASE_LOCK_MS = 30_000;
const MAX_LOCK_MS = 15 * 60_000;

/** Milliseconds until the key may try again; 0 when it is not locked. */
export function retryAfterMs(state: ThrottleState | null, now: Date): number {
  if (!state?.lockedUntil) return 0;
  return Math.max(0, state.lockedUntil.getTime() - now.getTime());
}

/** The state after one more failed attempt. */
export function recordFailure(state: ThrottleState | null, policy: ThrottlePolicy, now: Date): ThrottleState {
  const fresh = !state || now.getTime() - state.windowStart.getTime() > policy.windowMs;
  const failures = (fresh ? 0 : state.failures) + 1;
  const lockLevel = state?.lockLevel ?? 0;
  if (failures >= policy.maxFailures) {
    const lockMs = Math.min(BASE_LOCK_MS * 2 ** lockLevel, MAX_LOCK_MS);
    return { failures: 0, windowStart: now, lockLevel: lockLevel + 1, lockedUntil: new Date(now.getTime() + lockMs) };
  }
  return { failures, windowStart: fresh ? now : state.windowStart, lockLevel, lockedUntil: state?.lockedUntil ?? null };
}
