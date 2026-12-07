import { http, HttpResponse, type JsonBodyType } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NotFoundError } from "@/lib/data-source/types";
import { GitHubError } from "@/lib/github/errors";
import { GitHubDataSource } from "@/lib/github/data-source";
import { recordRateLimit } from "@/lib/github/rate-limit";
import { MAX_FILES } from "@/lib/github/pr-detail";
import type { GqlPullRequest } from "@/lib/github/queries";
import { MAX_IMPORTANCE } from "@/lib/validation/settings";
import { detailFixture } from "../fixtures/detail";
import { gqlPullRequest } from "../fixtures/github";

// Prisma calls here use relations and `include`, which the in-memory fixture does not model: stub each call instead.
const db = vi.hoisted(() => ({
  gitHubAccount: { findMany: vi.fn() },
  gitHubAccountRepository: { findFirst: vi.fn() },
  installation: { findMany: vi.fn() },
  repository: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn() },
  repoGroup: { upsert: vi.fn(), deleteMany: vi.fn() },
  repoSettings: { upsert: vi.fn() },
  user: { findUniqueOrThrow: vi.fn() },
}));
const mocks = vi.hoisted(() => ({ ensureDiscovered: vi.fn(), discoverAccount: vi.fn(), execute: vi.fn(), invalidate: vi.fn() }));
vi.mock("@/server/db/prisma", () => ({ prisma: db }));
vi.mock("@/server/services/discovery", () => ({ ensureDiscovered: mocks.ensureDiscovered, discoverAccount: mocks.discoverAccount }));
vi.mock("@/server/services/github-tokens", async () => {
  const { createGitHubClient } = await import("@/lib/github/client");
  // The token names the account, so handlers can tell which account's client made a request.
  return { getAccountClient: async (a: { id: string }) => createGitHubClient({ token: `tok-${a.id}`, owner: `account:${a.id}`, sleep: async () => {}, random: () => 0.5 }) };
});
vi.mock("@/server/cache", () => ({
  cachedPulls: async (_u: string, load: () => Promise<{ pulls: unknown[] }>) => (await load()).pulls,
  invalidateUser: mocks.invalidate,
}));
vi.mock("@/lib/github/pr-mutations", () => ({ executeGitHubAction: mocks.execute }));

const API = "https://api.github.com";
const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
beforeEach(() => vi.clearAllMocks());

const source = () => new GitHubDataSource("u1");
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

interface RepoSpec { owner: string; name: string; included?: boolean }
const account = (id: string, repos: RepoSpec[]) => ({
  id, userId: "u1", login: id, avatarUrl: null, createdAt: new Date(), discoveredAt: null,
  repositories: repos.map((r) => ({
    repository: { fullName: `${r.owner}/${r.name}`, owner: r.owner, name: r.name, settings: r.included === undefined ? [] : [{ included: r.included }] },
  })),
});

type RepoNode = { owner: { login: string }; name: string; open: { nodes: (GqlPullRequest | null)[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } }; recent: { nodes: (GqlPullRequest | null)[] } };
const repoNode = (owner: string, name: string, open: GqlPullRequest[], more = false, recent: GqlPullRequest[] = []): RepoNode => ({
  owner: { login: owner }, name,
  open: { nodes: open, pageInfo: { hasNextPage: more, endCursor: more ? "c1" : null } },
  recent: { nodes: recent },
});

interface GqlCall { token: string; query: string; variables: Record<string, unknown> }
/** Serves GraphQL with `reply`; records which account asked what. */
function serveGraphql(reply: (call: GqlCall) => JsonBodyType) {
  const calls: GqlCall[] = [];
  server.use(
    http.post(`${API}/graphql`, async ({ request }) => {
      const body = (await request.json()) as { query: string; variables: Record<string, unknown> };
      const call = { token: request.headers.get("authorization")!.replace(/^(token|bearer) /i, ""), query: body.query, variables: body.variables };
      calls.push(call);
      return HttpResponse.json(reply(call));
    }),
  );
  return calls;
}
/** The repositories a batch query asked for, as "owner/name". */
const batchRepos = (v: Record<string, unknown>) => Object.keys(v).filter((k) => /^o\d+$/.test(k)).map((k) => `${v[k]}/${v[`n${k.slice(1)}`]}`);

describe("listPullRequests", () => {
  it("queries each included repository once, with the first account that can see it", async () => {
    db.gitHubAccount.findMany.mockResolvedValue([
      account("a1", [{ owner: "acme", name: "web" }, { owner: "acme", name: "api", included: false }]),
      account("a2", [{ owner: "acme", name: "web" }, { owner: "beta", name: "cli", included: true }]),
    ]);
    const calls = serveGraphql(({ variables }) => ({
      data: Object.fromEntries(batchRepos(variables).map((full, i) => {
        const [owner, name] = full.split("/") as [string, string];
        return [`r${i}`, repoNode(owner, name, [gqlPullRequest({ number: i + 1 })])];
      })),
    }));
    const pulls = await source().listPullRequests();
    expect(mocks.ensureDiscovered).toHaveBeenCalledWith("u1");
    expect(calls.map((c) => [c.token, batchRepos(c.variables)])).toEqual([["tok-a1", ["acme/web"]], ["tok-a2", ["beta/cli"]]]);
    expect(pulls.map((p) => p.id).sort()).toEqual(["acme/web#1", "beta/cli#1"]);
  });

  it("asks for at most eight repositories per request", async () => {
    db.gitHubAccount.findMany.mockResolvedValue([account("a1", Array.from({ length: 9 }, (_, i) => ({ owner: "acme", name: `r${i}` })))]);
    const calls = serveGraphql(() => ({ data: {} }));
    await source().listPullRequests();
    expect(calls.map((c) => batchRepos(c.variables).length)).toEqual([8, 1]);
  });

  it("follows open-PR pages, keeps recent closed PRs from the last 30 days, and skips repositories it lost access to", async () => {
    db.gitHubAccount.findMany.mockResolvedValue([account("a1", [{ owner: "acme", name: "web" }, { owner: "acme", name: "gone" }])]);
    const calls = serveGraphql(({ query, variables }) => {
      if (query.includes("OpenPullRequestPage"))
        return { data: { repository: { pullRequests: { nodes: [gqlPullRequest({ number: 2 }), null], pageInfo: { hasNextPage: false, endCursor: null } } } } };
      const recent = [
        gqlPullRequest({ number: 10, state: "MERGED", updatedAt: ago(5) }),
        gqlPullRequest({ number: 11, state: "CLOSED", updatedAt: ago(40) }),
      ];
      expect(batchRepos(variables)).toEqual(["acme/web", "acme/gone"]);
      return { data: { r0: repoNode("acme", "web", [gqlPullRequest({ number: 1 })], true, recent), r1: null } };
    });
    const pulls = await source().listPullRequests();
    expect(calls[1]!.variables).toEqual({ owner: "acme", name: "web", after: "c1" });
    expect(pulls.map((p) => p.number)).toEqual([1, 2, 10]);
  });

  // GitHub would offer 20 pages here; only ten are read.
  it("stops following open-PR pages after ten", async () => {
    db.gitHubAccount.findMany.mockResolvedValue([account("a1", [{ owner: "acme", name: "web" }])]);
    let n = 1;
    const calls = serveGraphql(({ query }) =>
      query.includes("OpenPullRequestPage")
        ? { data: { repository: { pullRequests: { nodes: [gqlPullRequest({ number: ++n })], pageInfo: { hasNextPage: n < 20, endCursor: `c${n}` } } } } }
        : { data: { r0: repoNode("acme", "web", [gqlPullRequest({ number: 1 })], true) } },
    );
    const pulls = await source().listPullRequests();
    expect(calls).toHaveLength(10);
    expect(pulls).toHaveLength(10);
  });

  it("sends no request for an account whose repositories are all excluded", async () => {
    db.gitHubAccount.findMany.mockResolvedValue([account("a1", [{ owner: "acme", name: "web", included: false }])]);
    const calls = serveGraphql(() => ({ data: {} }));
    expect(await source().listPullRequests()).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("keeps the pages already read when a repository disappears while paging", async () => {
    db.gitHubAccount.findMany.mockResolvedValue([account("a1", [{ owner: "acme", name: "web" }])]);
    const calls = serveGraphql(({ query }) =>
      query.includes("OpenPullRequestPage") ? { data: { repository: null } } : { data: { r0: repoNode("acme", "web", [gqlPullRequest({ number: 1 })], true) } },
    );
    expect((await source().listPullRequests()).map((p) => p.number)).toEqual([1]);
    expect(calls).toHaveLength(2);
  });

  it("keeps the repositories that loaded when others returned errors", async () => {
    db.gitHubAccount.findMany.mockResolvedValue([account("a1", [{ owner: "acme", name: "web" }, { owner: "acme", name: "secret" }])]);
    serveGraphql(() => ({
      data: { r0: repoNode("acme", "web", [gqlPullRequest({ number: 1 })]), r1: null },
      errors: [{ type: "NOT_FOUND", path: ["r1"], message: "Could not resolve to a Repository" }],
    }));
    expect((await source().listPullRequests()).map((p) => p.id)).toEqual(["acme/web#1"]);
  });

  it("reports GitHub's rate limit instead of empty data", async () => {
    db.gitHubAccount.findMany.mockResolvedValue([account("a1", [{ owner: "acme", name: "web" }])]);
    serveGraphql(() => ({ data: null, errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }] }));
    const err = await source().listPullRequests().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GitHubError);
    expect(err).toMatchObject({ code: "RATE_LIMITED" });
  });
});

describe("pull request detail and files", () => {
  const link = { githubAccount: { id: "a1", userId: "u1" } };

  it("refuses PRs in repositories none of the user's accounts can see", async () => {
    db.gitHubAccountRepository.findFirst.mockResolvedValue(null);
    await expect(source().getPullRequestDetail("acme/secret#1")).rejects.toBeInstanceOf(NotFoundError);
    expect(db.gitHubAccountRepository.findFirst.mock.calls[0]![0].where).toEqual({ githubAccount: { userId: "u1" }, repository: { owner: "acme", name: "secret" } });
    await expect(source().listPullRequestFiles("acme/secret#1")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("says not found when GitHub has no such PR", async () => {
    db.gitHubAccountRepository.findFirst.mockResolvedValue(link);
    serveGraphql(() => ({ data: { repository: null } }));
    await expect(source().getPullRequestDetail("acme/web#404")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("reads the detail with the linked account's token and maps it", async () => {
    db.gitHubAccountRepository.findFirst.mockResolvedValue(link);
    const empty = { nodes: [] };
    const calls = serveGraphql(() => ({
      data: {
        repository: {
          viewerPermission: "WRITE", mergeCommitAllowed: true, squashMergeAllowed: true, rebaseMergeAllowed: true, labels: empty, assignableUsers: empty,
          pullRequest: {
            ...gqlPullRequest({ number: 7 }), id: "PR_7", body: "Hi", headRefOid: "a".repeat(40), isMergeQueueEnabled: false, viewerCanUpdateBranch: false,
            reviews: empty, comments: empty, threads: empty, history: { totalCount: 0, nodes: [] }, checksCommit: empty, timelineItems: empty,
          },
        },
      },
    }));
    const detail = await source().getPullRequestDetail("acme/web#7");
    expect(calls.map((c) => [c.token, c.variables])).toEqual([["tok-a1", { owner: "acme", name: "web", number: 7 }]]);
    expect(detail).toMatchObject({ pr: { number: 7 }, headSha: "a".repeat(40), body: "Hi" });
  });

  it("passes a failed GraphQL request on as a GitHub error, not as missing data", async () => {
    db.gitHubAccountRepository.findFirst.mockResolvedValue(link);
    server.use(http.post(`${API}/graphql`, () => HttpResponse.json({ message: "Server Error" }, { status: 502 })));
    await expect(source().getPullRequestDetail("acme/web#7")).rejects.toMatchObject({ name: "GitHubError", status: 502 });
  });

  function serveFiles(total: number) {
    const pages: number[] = [];
    server.use(
      http.get(`${API}/repos/acme/web/pulls/7/files`, ({ request }) => {
        const url = new URL(request.url);
        const page = Number(url.searchParams.get("page"));
        pages.push(page);
        const start = (page - 1) * 100;
        const count = Math.max(0, Math.min(100, total - start));
        return HttpResponse.json(Array.from({ length: count }, (_, i) => ({ filename: `f${start + i}.ts`, status: "modified", additions: 1, deletions: 0, changes: 1, patch: "@@ -1 +1 @@\n+x" })));
      }),
    );
    return pages;
  }

  it("pages through changed files until a short page", async () => {
    db.gitHubAccountRepository.findFirst.mockResolvedValue(link);
    const pages = serveFiles(250);
    const out = await source().listPullRequestFiles("acme/web#7");
    expect(pages).toEqual([1, 2, 3]);
    expect(out.files).toHaveLength(250);
    expect(out.truncated).toBe(false);
  });

  it("stops at the file limit and says the list is truncated", async () => {
    db.gitHubAccountRepository.findFirst.mockResolvedValue(link);
    const pages = serveFiles(1000);
    const out = await source().listPullRequestFiles("acme/web#7");
    expect(pages).toEqual([1, 2, 3]);
    expect(out.files).toHaveLength(MAX_FILES);
    expect(out.truncated).toBe(true);
  });
});

describe("executeAction", () => {
  it("runs the action with the account's client, then returns the last known state if the refetch fails", async () => {
    db.gitHubAccountRepository.findFirst.mockResolvedValue({ githubAccount: { id: "a1", userId: "u1" } });
    mocks.execute.mockResolvedValue("Approved");
    serveGraphql(() => ({ data: null, errors: [{ type: "INTERNAL", message: "boom" }] }));
    const detail = detailFixture();
    const approve = { type: "review", event: "APPROVE", body: "" } as const;
    const out = await source().executeAction("acme/web#42", approve, detail);
    expect(mocks.execute).toHaveBeenCalledWith(expect.anything(), { owner: "acme", repo: "web", number: 42 }, detail, approve);
    expect(mocks.invalidate).toHaveBeenCalledWith("u1");
    expect(out).toEqual({ pr: detail.pr, message: "Approved" });
  });
});

describe("updateRepositorySettings", () => {
  const repoRow = { id: "rp1", name: "web", fullName: "acme/web", owner: "acme", isPrivate: false, defaultBranch: "main" };
  beforeEach(() => {
    db.repository.findFirst.mockResolvedValue(repoRow);
    db.repository.findMany.mockResolvedValue([{ ...repoRow, settings: [] }]);
    db.repoGroup.upsert.mockResolvedValue({ id: "g1" });
  });

  it("only changes repositories linked to the user's own accounts", async () => {
    db.repository.findFirst.mockResolvedValue(null);
    await expect(source().updateRepositorySettings("other/repo", { favourite: true })).rejects.toBeInstanceOf(NotFoundError);
    expect(db.repository.findFirst.mock.calls[0]![0].where).toEqual({ fullName: "other/repo", accounts: { some: { githubAccount: { userId: "u1" } } } });
    expect(db.repoSettings.upsert).not.toHaveBeenCalled();
  });

  it("clamps importance, creates the named group and removes unused groups", async () => {
    await source().updateRepositorySettings("acme/web", { importance: MAX_IMPORTANCE + 5, group: "Frontend" });
    expect(db.repoGroup.upsert.mock.calls[0]![0].create).toEqual({ userId: "u1", name: "Frontend" });
    expect(db.repoSettings.upsert.mock.calls[0]![0].update).toEqual({ importance: MAX_IMPORTANCE, groupId: "g1" });
    expect(db.repoGroup.deleteMany).toHaveBeenCalledWith({ where: { userId: "u1", settings: { none: {} } } });
    expect(mocks.invalidate).toHaveBeenCalledWith("u1");

    await source().updateRepositorySettings("acme/web", { importance: -3, group: "" });
    expect(db.repoSettings.upsert.mock.calls[1]![0].update).toEqual({ importance: 0, groupId: null });
  });

  it("writes only the fields given and returns the repository with its stored settings", async () => {
    db.repository.findMany.mockResolvedValue([{ ...repoRow, settings: [{ included: false, favourite: true, group: { name: "Frontend" }, importance: 3 }] }]);
    const updated = await source().updateRepositorySettings("acme/web", { included: false, favourite: true });
    expect(db.repoSettings.upsert.mock.calls[0]![0].update).toEqual({ included: false, favourite: true });
    expect(db.repoGroup.upsert).not.toHaveBeenCalled();
    expect(updated).toMatchObject({ fullName: "acme/web", included: false, favourite: true, group: "Frontend", importance: 3 });
  });

  it("reports the repository as not found when it is no longer listed after the update", async () => {
    db.repository.findMany.mockResolvedValue([]);
    await expect(source().updateRepositorySettings("acme/web", { favourite: true })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("viewer, organisations and connections", () => {
  it("names the viewer after the first connected account, or the user without one", async () => {
    db.gitHubAccount.findMany.mockResolvedValueOnce([{ login: "alice", avatarUrl: "https://a/x" }]);
    expect(await source().getViewer()).toEqual({ login: "alice", name: null, avatarUrl: "https://a/x" });
    db.gitHubAccount.findMany.mockResolvedValueOnce([]);
    db.user.findUniqueOrThrow.mockResolvedValue({ name: "Alice A", image: null });
    expect(await source().getViewer()).toEqual({ login: "Alice A", name: "Alice A", avatarUrl: null });
  });

  it("rediscovers every account and counts the user's repositories", async () => {
    db.gitHubAccount.findMany.mockResolvedValue([{ id: "a1" }, { id: "a2" }]);
    db.repository.count.mockResolvedValue(12);
    expect(await source().discoverRepositories()).toBe(12);
    expect(mocks.discoverAccount.mock.calls.map(([a]) => a.id)).toEqual(["a1", "a2"]);
    expect(mocks.invalidate).toHaveBeenCalledWith("u1");
  });

  it("lists only organisations installed for the user's own accounts", async () => {
    db.installation.findMany.mockResolvedValue([
      { accountLogin: "acme", accountType: "Organization" },
      { accountLogin: "alice", accountType: "User" },
    ]);
    expect(await source().listOrganisations()).toEqual([
      { login: "acme", name: "acme", avatarUrl: null, kind: "Organization" },
      { login: "alice", name: "alice", avatarUrl: null, kind: "User" },
    ]);
    expect(db.installation.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { accounts: { some: { githubAccount: { userId: "u1" } } } } }));
  });

  it("lists the user's connected accounts with their installations, last discovery and last seen rate limit", async () => {
    recordRateLimit("account:a1", { "x-ratelimit-limit": "5000", "x-ratelimit-remaining": "4321", "x-ratelimit-reset": "1800000000" } as never);
    db.gitHubAccount.findMany.mockResolvedValue([
      {
        id: "a1", login: "alice", avatarUrl: "https://a/x", discoveredAt: new Date("2026-12-01T10:00:00Z"),
        installations: [{ installation: { accountLogin: "acme", accountType: "Organization", _count: { repositories: 7 } } }],
      },
      { id: "a2", login: "alice-work", avatarUrl: null, discoveredAt: null, installations: [] },
    ]);
    expect(await source().listConnections()).toEqual([
      {
        login: "alice", avatarUrl: "https://a/x", lastDiscoveredAt: "2026-12-01T10:00:00.000Z",
        rateLimit: { remaining: 4321, limit: 5000, resetAt: new Date(1_800_000_000_000).toISOString() },
        installations: [{ login: "acme", kind: "Organization", repositoryCount: 7 }],
      },
      { login: "alice-work", avatarUrl: null, lastDiscoveredAt: null, rateLimit: null, installations: [] },
    ]);
    expect(db.gitHubAccount.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "u1" } }));
  });
});
