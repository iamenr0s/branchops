import "server-only";
import { getDataSource } from "@/lib/data-source/factory";
import type { PullsPayload } from "@/types/pr";

export async function getPullsPayload(): Promise<PullsPayload> {
  const source = await getDataSource();
  const [viewer, organisations, repositories, pullRequests] = await Promise.all([
    source.getViewer(),
    source.listOrganisations(),
    source.listRepositories(),
    source.listPullRequests(),
  ]);
  return { mode: source.mode, viewer, organisations, repositories, pullRequests, fetchedAt: new Date().toISOString() };
}
