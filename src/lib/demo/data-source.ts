import { MAX_IMPORTANCE } from "@/lib/validation/settings";
import { NotFoundError, type PRDataSource } from "@/lib/data-source/types";
import { executeDemoAction, getDemoDetail, getDemoFiles } from "@/lib/demo/details";
import { getDemoStore } from "@/lib/demo/store";
import type { PullRequestAction } from "@/types/pr-detail";
import type { Connection, RepoSettingsPatch, Repository } from "@/types/pr";

export class DemoDataSource implements PRDataSource {
  readonly mode = "demo" as const;

  async getViewer() {
    return getDemoStore().viewer;
  }

  async listOrganisations() {
    return getDemoStore().organisations;
  }

  async listRepositories() {
    return getDemoStore().repositories;
  }

  async listPullRequests() {
    const store = getDemoStore();
    const excluded = new Set(store.repositories.filter((r) => !r.included).map((r) => r.fullName));
    return store.pullRequests.filter((pr) => !excluded.has(pr.repoFullName));
  }

  /** The simulated identity: one connection with an installation per demo organisation. */
  async listConnections(): Promise<Connection[]> {
    const { viewer, organisations, repositories } = getDemoStore();
    return [
      {
        login: viewer.login,
        avatarUrl: viewer.avatarUrl,
        lastDiscoveredAt: new Date().toISOString(),
        rateLimit: null,
        installations: organisations.map((o) => ({
          login: o.login,
          kind: o.kind,
          repositoryCount: repositories.filter((r) => r.owner === o.login).length,
        })),
      },
    ];
  }

  async discoverRepositories() {
    return getDemoStore().repositories.length;
  }

  async updateRepositorySettings(repoId: string, patch: RepoSettingsPatch): Promise<Repository> {
    const repo = getDemoStore().repositories.find((r) => r.id === repoId);
    if (!repo) throw new NotFoundError("Repository");
    if (patch.included !== undefined) repo.included = patch.included;
    if (patch.favourite !== undefined) repo.favourite = patch.favourite;
    if (patch.group !== undefined) repo.group = patch.group;
    if (patch.importance !== undefined) repo.importance = Math.min(MAX_IMPORTANCE, Math.max(0, patch.importance));
    return repo;
  }

  async getPullRequestDetail(prId: string) {
    return getDemoDetail(getDemoStore(), prId);
  }

  async listPullRequestFiles(prId: string) {
    return getDemoFiles(getDemoStore(), prId);
  }

  async executeAction(prId: string, action: PullRequestAction) {
    return executeDemoAction(getDemoStore(), prId, action);
  }
}
