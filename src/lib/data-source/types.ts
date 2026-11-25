import type { ActionOutcome, FilesPayload, PullRequestAction, PullRequestDetail } from "@/types/pr-detail";
import type { Connection, DataSourceMode, Organisation, PullRequest, RepoSettingsPatch, Repository, Viewer } from "@/types/pr";

/**
 * The single data interface (ADR-001). UI and services talk only to this; GitHubDataSource and
 * DemoDataSource implement it. PR write operations are added with the mutation pipeline (Phase 3).
 */
export interface PRDataSource {
  readonly mode: DataSourceMode;
  getViewer(): Promise<Viewer>;
  listOrganisations(): Promise<Organisation[]>;
  /** Every accessible repository with the user's settings, including excluded ones. */
  listRepositories(): Promise<Repository[]>;
  /** Open PRs plus recently closed/merged PRs, from included repositories only. `fresh` bypasses caches. */
  listPullRequests(options?: { fresh?: boolean }): Promise<PullRequest[]>;
  /** Connected GitHub identities and their installations. */
  listConnections(): Promise<Connection[]>;
  /** Re-runs repository discovery; returns the number of accessible repositories. */
  discoverRepositories(): Promise<number>;
  /** Throws NotFoundError when the repository is not accessible to the current user. */
  updateRepositorySettings(repoId: string, patch: RepoSettingsPatch): Promise<Repository>;
  /** Fresh (uncached) detail for one PR; throws NotFoundError when not accessible. */
  getPullRequestDetail(prId: string): Promise<PullRequestDetail>;
  /** Changed files with patches, size-limited. */
  listPullRequestFiles(prId: string): Promise<FilesPayload>;
  /**
   * Performs one write on GitHub (or simulates it). Callers must go through the mutation pipeline in
   * src/server/actions, which validates, deduplicates, revalidates eligibility and audits first.
   */
  executeAction(prId: string, action: PullRequestAction, detail: PullRequestDetail): Promise<ActionOutcome>;
}

export class NotFoundError extends Error {
  constructor(what: string) {
    super(`${what} was not found or is not accessible`);
    this.name = "NotFoundError";
  }
}

/** GitHub would refuse the action in the PR's current state; the reason is safe to show to the user. */
export class EligibilityError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "EligibilityError";
  }
}
