import type { DataSourceMode, Organisation, PullRequest, Repository, Viewer } from "@/types/pr";

/**
 * The single data interface (ADR-001). UI and services talk only to this; GitHubDataSource and
 * DemoDataSource implement it. Write operations are added with the mutation pipeline (Phase 3).
 */
export interface PRDataSource {
  readonly mode: DataSourceMode;
  getViewer(): Promise<Viewer>;
  listOrganisations(): Promise<Organisation[]>;
  listRepositories(): Promise<Repository[]>;
  /** Open PRs plus PRs closed or merged within the history window (used by views and analytics). */
  listPullRequests(): Promise<PullRequest[]>;
}
