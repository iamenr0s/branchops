import "server-only";
import { MAX_IMPORTANCE } from "@/lib/validation/settings";
import { GraphqlResponseError } from "@octokit/graphql";
import { NotFoundError, type PRDataSource } from "@/lib/data-source/types";
import { GitHubError } from "@/lib/github/errors";
import { DEFAULT_REPO_SETTINGS, mapPullRequest, mapRepository } from "@/lib/github/mapper";
import { executeGitHubAction } from "@/lib/github/pr-mutations";
import { mapFile, mapPullRequestDetail, MAX_FILES, PR_DETAIL_QUERY, type GqlDetailResponse, type RestFile } from "@/lib/github/pr-detail";
import { getRateLimit } from "@/lib/github/rate-limit";
import { parsePrId } from "@/lib/validation/pr-actions";
import type { ActionOutcome, FilesPayload, PullRequestAction, PullRequestDetail } from "@/types/pr-detail";
import { buildBatchQuery, OPEN_PAGE_QUERY, REPOS_PER_BATCH, type GqlPullRequest, type GqlRepository, type RepoRef } from "@/lib/github/queries";
import { cachedPulls, invalidateUser } from "@/server/cache";
import { prisma } from "@/server/db/prisma";
import { discoverAccount, ensureDiscovered } from "@/server/services/discovery";
import { getAccountClient } from "@/server/services/github-tokens";
import type { Connection, Organisation, PullRequest, RepoSettingsPatch, Repository, Viewer } from "@/types/pr";
import type { Octokit } from "@octokit/core";

const HISTORY_DAYS = 30;
const MAX_OPEN_PAGES = 10;

type BatchData = Record<string, GqlRepository | null | { cost: number; remaining: number; resetAt: string }>;

/** Runs a GraphQL read; partial results are kept when only some repositories failed (e.g. lost access). */
async function graphqlRead<T>(client: Octokit, query: string, variables: Record<string, unknown>): Promise<T> {
  try {
    return await client.graphql<T>(query, variables);
  } catch (err) {
    if (err instanceof GraphqlResponseError) {
      // A primary rate limit hit is HTTP 200 with a RATE_LIMITED error in the body.
      if (err.errors?.some((e) => (e as { type?: string }).type === "RATE_LIMITED")) throw new GitHubError("RATE_LIMITED", 200);
      if (err.data) return err.data as T;
    }
    throw err;
  }
}

/** Live data for one signed-in user. Reads use that user's own tokens, so GitHub enforces access (ADR-011). */
export class GitHubDataSource implements PRDataSource {
  readonly mode = "github" as const;

  constructor(private readonly userId: string) {}

  private accounts() {
    return prisma.gitHubAccount.findMany({ where: { userId: this.userId }, orderBy: { createdAt: "asc" } });
  }

  async getViewer(): Promise<Viewer> {
    const [primary] = await this.accounts();
    if (primary) return { login: primary.login, name: null, avatarUrl: primary.avatarUrl };
    const user = await prisma.user.findUniqueOrThrow({ where: { id: this.userId } });
    return { login: user.name ?? "", name: user.name, avatarUrl: user.image };
  }

  async listOrganisations(): Promise<Organisation[]> {
    const installations = await prisma.installation.findMany({
      where: { accounts: { some: { githubAccount: { userId: this.userId } } } },
      orderBy: { accountLogin: "asc" },
    });
    return installations.map((i) => ({ login: i.accountLogin, name: i.accountLogin, avatarUrl: null, kind: i.accountType }));
  }

  async listRepositories(): Promise<Repository[]> {
    await ensureDiscovered(this.userId);
    const rows = await prisma.repository.findMany({
      where: { accounts: { some: { githubAccount: { userId: this.userId } } } },
      include: { settings: { where: { userId: this.userId }, include: { group: true } } },
      orderBy: { fullName: "asc" },
    });
    return rows.map((r) => {
      const s = r.settings[0];
      return mapRepository(
        {
          name: r.name,
          nameWithOwner: r.fullName,
          isPrivate: r.isPrivate,
          owner: { login: r.owner },
          defaultBranchRef: { name: r.defaultBranch },
          // Allowed merge methods are read per PR when merging (Phase 3).
          mergeCommitAllowed: false,
          squashMergeAllowed: false,
          rebaseMergeAllowed: false,
        },
        s ? { included: s.included, favourite: s.favourite, group: s.group?.name ?? null, importance: s.importance } : DEFAULT_REPO_SETTINGS,
      );
    });
  }

  listPullRequests(options?: { fresh?: boolean }): Promise<PullRequest[]> {
    return cachedPulls(this.userId, () => this.loadPullRequests(), options?.fresh ?? false);
  }

  private async loadPullRequests(): Promise<{ pulls: PullRequest[]; repos: string[] }> {
    await ensureDiscovered(this.userId);
    const accounts = await prisma.gitHubAccount.findMany({
      where: { userId: this.userId },
      orderBy: { createdAt: "asc" },
      include: {
        repositories: {
          where: { repository: { archived: false } },
          include: { repository: { include: { settings: { where: { userId: this.userId } } } } },
        },
      },
    });

    // Each repository is queried once, with the first connected account that can access it.
    const seen = new Set<string>();
    const historyCutoff = Date.now() - HISTORY_DAYS * 86_400_000;
    const pulls: PullRequest[] = [];
    for (const account of accounts) {
      const refs: RepoRef[] = [];
      for (const { repository: r } of account.repositories) {
        if (seen.has(r.fullName) || r.settings[0]?.included === false) continue;
        seen.add(r.fullName);
        refs.push({ owner: r.owner, name: r.name });
      }
      if (refs.length === 0) continue;
      const client = await getAccountClient(account);
      for (let i = 0; i < refs.length; i += REPOS_PER_BATCH) {
        const batch = refs.slice(i, i + REPOS_PER_BATCH);
        const { query, variables } = buildBatchQuery(batch);
        const data = await graphqlRead<BatchData>(client, query, variables);
        for (const [idx, ref] of batch.entries()) {
          const node = data[`r${idx}`] as GqlRepository | null | undefined;
          if (!node) continue;
          const repo = { owner: node.owner.login, name: node.name };
          const open = node.open.nodes.filter((n): n is GqlPullRequest => n !== null);
          let pageInfo = node.open.pageInfo;
          for (let page = 1; pageInfo.hasNextPage && pageInfo.endCursor && page < MAX_OPEN_PAGES; page++) {
            const next = await graphqlRead<{ repository: { pullRequests: GqlRepository["open"] } | null }>(client, OPEN_PAGE_QUERY, { owner: ref.owner, name: ref.name, after: pageInfo.endCursor });
            if (!next.repository) break;
            open.push(...next.repository.pullRequests.nodes.filter((n): n is GqlPullRequest => n !== null));
            pageInfo = next.repository.pullRequests.pageInfo;
          }
          pulls.push(...open.map((n) => mapPullRequest(n, repo)));
          pulls.push(
            ...node.recent.nodes
              .filter((n): n is GqlPullRequest => n !== null && new Date(n.updatedAt).getTime() >= historyCutoff)
              .map((n) => mapPullRequest(n, repo)),
          );
        }
      }
    }
    return { pulls, repos: [...seen] };
  }

  async listConnections(): Promise<Connection[]> {
    const accounts = await prisma.gitHubAccount.findMany({
      where: { userId: this.userId },
      orderBy: { createdAt: "asc" },
      include: { installations: { include: { installation: { include: { _count: { select: { repositories: true } } } } } } },
    });
    return accounts.map((a) => {
      const rl = getRateLimit(`account:${a.id}`);
      return {
        login: a.login,
        avatarUrl: a.avatarUrl,
        lastDiscoveredAt: a.discoveredAt?.toISOString() ?? null,
        rateLimit: rl ? { remaining: rl.remaining, limit: rl.limit, resetAt: rl.resetAt } : null,
        installations: a.installations.map(({ installation: i }) => ({ login: i.accountLogin, kind: i.accountType, repositoryCount: i._count.repositories })),
      };
    });
  }

  async discoverRepositories(): Promise<number> {
    const accounts = await this.accounts();
    for (const a of accounts) await discoverAccount(a);
    invalidateUser(this.userId);
    return prisma.repository.count({ where: { accounts: { some: { githubAccount: { userId: this.userId } } } } });
  }

  async updateRepositorySettings(repoId: string, patch: RepoSettingsPatch): Promise<Repository> {
    // Data isolation: only repositories linked to one of this user's accounts.
    const repo = await prisma.repository.findFirst({ where: { fullName: repoId, accounts: { some: { githubAccount: { userId: this.userId } } } } });
    if (!repo) throw new NotFoundError("Repository");
    let groupId: string | null | undefined;
    if (patch.group !== undefined) {
      groupId = patch.group
        ? (await prisma.repoGroup.upsert({ where: { userId_name: { userId: this.userId, name: patch.group } }, create: { userId: this.userId, name: patch.group }, update: {} })).id
        : null;
    }
    const data = {
      ...(patch.included !== undefined ? { included: patch.included } : {}),
      ...(patch.favourite !== undefined ? { favourite: patch.favourite } : {}),
      ...(patch.importance !== undefined ? { importance: Math.min(MAX_IMPORTANCE, Math.max(0, patch.importance)) } : {}),
      ...(groupId !== undefined ? { groupId } : {}),
    };
    await prisma.repoSettings.upsert({
      where: { userId_repositoryId: { userId: this.userId, repositoryId: repo.id } },
      create: { userId: this.userId, repositoryId: repo.id, ...data },
      update: data,
    });
    // Remove groups nobody uses any more.
    await prisma.repoGroup.deleteMany({ where: { userId: this.userId, settings: { none: {} } } });
    invalidateUser(this.userId);
    const updated = (await this.listRepositories()).find((r) => r.fullName === repoId);
    if (!updated) throw new NotFoundError("Repository");
    return updated;
  }

  /** The client of the first connected account that can access this repository (data isolation). */
  private async clientFor(owner: string, repo: string) {
    const link = await prisma.gitHubAccountRepository.findFirst({
      where: { githubAccount: { userId: this.userId }, repository: { owner, name: repo } },
      orderBy: { githubAccount: { createdAt: "asc" } },
      include: { githubAccount: true },
    });
    if (!link) throw new NotFoundError("Pull request");
    return getAccountClient(link.githubAccount);
  }

  async getPullRequestDetail(prId: string): Promise<PullRequestDetail> {
    const { owner, repo, number } = parsePrId(prId);
    const client = await this.clientFor(owner, repo);
    const res = await graphqlRead<GqlDetailResponse>(client, PR_DETAIL_QUERY, { owner, name: repo, number });
    const detail = mapPullRequestDetail(res, owner, repo);
    if (!detail) throw new NotFoundError("Pull request");
    return detail;
  }

  async listPullRequestFiles(prId: string): Promise<FilesPayload> {
    const { owner, repo, number } = parsePrId(prId);
    const client = await this.clientFor(owner, repo);
    const files: RestFile[] = [];
    const perPage = 100;
    for (let page = 1; files.length < MAX_FILES; page++) {
      const { data } = await client.request("GET /repos/{owner}/{repo}/pulls/{pull_number}/files", { owner, repo, pull_number: number, per_page: perPage, page });
      files.push(...(data as RestFile[]));
      if (data.length < perPage) return { files: files.map(mapFile), truncated: false };
    }
    return { files: files.slice(0, MAX_FILES).map(mapFile), truncated: true };
  }

  async executeAction(prId: string, action: PullRequestAction, detail: PullRequestDetail): Promise<ActionOutcome> {
    const ref = parsePrId(prId);
    const client = await this.clientFor(ref.owner, ref.repo);
    const message = await executeGitHubAction(client, ref, detail, action);
    invalidateUser(this.userId);
    // Return GitHub's state after the write (merge state may still be recomputing; the UI refetches).
    const fresh = await this.getPullRequestDetail(prId).catch(() => detail);
    return { pr: fresh.pr, message };
  }
}
