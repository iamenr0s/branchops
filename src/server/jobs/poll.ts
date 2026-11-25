import "server-only";
import { getEnv, isDemoOnly } from "@/lib/env";
import { GitHubDataSource } from "@/lib/github/data-source";
import { activeUserIds } from "@/server/cache";
import { recordObservation } from "@/server/services/notifications";
import { getScoringRules } from "@/server/services/user-settings";

const g = globalThis as unknown as { __prccPollTimer?: ReturnType<typeof setInterval> };

/** Refreshes the PR cache of recently active users and records their notifications, sequentially (keeps request concurrency low). */
export async function pollOnce(): Promise<{ refreshed: number; failed: number }> {
  let refreshed = 0;
  let failed = 0;
  for (const userId of activeUserIds()) {
    try {
      const source = new GitHubDataSource(userId);
      const ctx = { mode: "github", userId } as const;
      const [pulls, viewer, rules] = await Promise.all([source.listPullRequests({ fresh: true }), source.getViewer(), getScoringRules(ctx)]);
      // Notifications (and Slack/Teams deliveries) also happen while the dashboard is not open.
      await recordObservation(ctx, viewer.login, pulls, rules.staleDays);
      refreshed++;
    } catch {
      failed++; // Errors are already typed and redacted; the next request surfaces them to the user.
    }
  }
  return { refreshed, failed };
}

/**
 * Polling fallback for missed webhooks (GitHub does not redeliver failures). POLL_INTERVAL_SECONDS=0 disables it.
 * shortcut: runs in-process, so each app replica polls its own users' caches; fine for a single self-hosted
 * instance, move to a shared job queue if the app is scaled horizontally.
 */
export function startPolling(): void {
  if (isDemoOnly() || g.__prccPollTimer) return;
  const seconds = getEnv().POLL_INTERVAL_SECONDS;
  if (seconds <= 0) return;
  let running = false;
  g.__prccPollTimer = setInterval(() => {
    if (running) return;
    running = true;
    void pollOnce().finally(() => (running = false));
  }, seconds * 1000);
  g.__prccPollTimer.unref?.();
}
