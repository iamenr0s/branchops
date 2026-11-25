import "server-only";
import { getDataSource } from "@/lib/data-source/factory";
import { getRequestContext, UnauthenticatedError } from "@/server/context";
import { recordObservation } from "@/server/services/notifications";
import { getScoringRules, listSavedViews } from "@/server/services/user-settings";
import type { PullsPayload } from "@/types/pr";

export async function getPullsPayload(): Promise<PullsPayload> {
  const ctx = await getRequestContext();
  if (ctx.mode === "anonymous") throw new UnauthenticatedError();
  const source = await getDataSource(ctx);
  const [viewer, organisations, repositories, pullRequests, savedViews, scoring] = await Promise.all([
    source.getViewer(),
    source.listOrganisations(),
    source.listRepositories(),
    source.listPullRequests(),
    listSavedViews(ctx),
    getScoringRules(ctx),
  ]);
  // Notifications are derived from the same working set the dashboard shows (§10).
  // A notification failure must not take the dashboard down; the next observation retries the transitions.
  await recordObservation(ctx, viewer.login, pullRequests, scoring.staleDays).catch(() => 0);
  return { mode: source.mode, viewer, organisations, repositories, pullRequests, savedViews, scoring, fetchedAt: new Date().toISOString() };
}
