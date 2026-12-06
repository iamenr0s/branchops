import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pollOnce, startPolling } from "@/server/jobs/poll";
import { DISCOVERY_MAX_AGE_MS, discoverAccount, ensureDiscovered } from "@/server/services/discovery";
import type { GitHubAccount } from "@/generated/prisma/client";

const m = vi.hoisted(() => {
  // Prisma calls return their arguments so the test can read what was written; $transaction runs them in order.
  const op = (name: string) => vi.fn((args: unknown) => ({ op: name, args }));
  return {
    prisma: {
      installation: { upsert: vi.fn(async ({ where }: { where: { githubInstallationId: number }; update?: unknown }) => ({ id: `inst-${where.githubInstallationId}` })) },
      repository: { upsert: vi.fn(async ({ where }: { where: { githubRepoId: number } }) => ({ id: `repo-${where.githubRepoId}` })) },
      gitHubAccountInstallation: { deleteMany: op("unlinkInstallations"), createMany: op("linkInstallations") },
      gitHubAccountRepository: { deleteMany: op("unlinkRepos"), createMany: op("linkRepos") },
      gitHubAccount: { update: op("markDiscovered"), findMany: vi.fn() },
      $transaction: vi.fn(async (ops: unknown[]) => ops),
    },
    installations: vi.fn(),
    repos: vi.fn(),
    env: { POLL_INTERVAL_SECONDS: 60 },
    demoOnly: false,
    activeUsers: [] as string[],
    failFor: new Set<string>(),
    record: vi.fn(),
    sources: [] as string[],
  };
});
vi.mock("@/server/db/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/server/services/github-tokens", () => ({ getAccountClient: async (a: GitHubAccount) => ({ account: a.id }) }));
vi.mock("@/lib/github/discovery", () => ({ listUserInstallations: m.installations, listUserInstallationRepos: m.repos }));
vi.mock("@/lib/env", () => ({ getEnv: () => m.env, isDemoOnly: () => m.demoOnly }));
vi.mock("@/server/cache", () => ({ activeUserIds: () => m.activeUsers }));
vi.mock("@/server/services/notifications", () => ({ recordObservation: m.record }));
vi.mock("@/server/services/user-settings", () => ({ getScoringRules: async () => ({ staleDays: 14 }) }));
vi.mock("@/lib/github/data-source", () => ({
  GitHubDataSource: class {
    constructor(private readonly userId: string) {
      m.sources.push(userId);
    }
    async listPullRequests(opts: { fresh?: boolean }) {
      if (m.failFor.has(this.userId)) throw new Error("GitHub unavailable");
      return [{ id: `${this.userId}-pr`, fresh: opts.fresh }];
    }
    async getViewer() {
      return { login: `${this.userId}-login` };
    }
  },
}));

const account = (id: string, discoveredAt: Date | null = null) => ({ id, userId: "u1", discoveredAt }) as GitHubAccount;
const repo = (id: number, name: string) => ({ id, owner: "acme", name, fullName: `acme/${name}`, isPrivate: false, archived: false, defaultBranch: "main" });
type Op = { op: string; args: { where?: unknown; data?: unknown } };

beforeEach(() => {
  vi.clearAllMocks();
  m.activeUsers = [];
  m.failFor.clear();
  m.sources = [];
  m.demoOnly = false;
  m.env.POLL_INTERVAL_SECONDS = 60;
});

describe("discoverAccount", () => {
  it("syncs the installations and repositories the account can reach, and drops links it lost", async () => {
    m.installations.mockResolvedValue([
      { id: 1, accountLogin: "acme", accountType: "ORGANIZATION", suspended: false },
      { id: 2, accountLogin: "paused-org", accountType: "ORGANIZATION", suspended: true },
      { id: 3, accountLogin: "alice", accountType: "USER", suspended: false },
    ]);
    m.repos.mockImplementation(async (_c: unknown, inst: number) => (inst === 1 ? [repo(10, "web"), repo(11, "api")] : [repo(30, "dotfiles")]));

    expect(await discoverAccount(account("a1"))).toBe(3);
    expect(m.repos.mock.calls.map(([, id]) => id)).toEqual([1, 3]); // the suspended installation is skipped
    expect(m.prisma.installation.upsert.mock.calls[0]![0].update).toMatchObject({ suspendedAt: null });

    const [ops] = m.prisma.$transaction.mock.calls[0]! as [Op[]];
    expect(ops.map((o) => o.op)).toEqual(["unlinkInstallations", "linkInstallations", "unlinkRepos", "linkRepos", "markDiscovered"]);
    expect(ops[0]!.args.where).toEqual({ githubAccountId: "a1", installationId: { notIn: ["inst-1", "inst-3"] } });
    expect(ops[2]!.args.where).toEqual({ githubAccountId: "a1", repositoryId: { notIn: ["repo-10", "repo-11", "repo-30"] } });
    expect(ops[3]!.args.data).toEqual(["repo-10", "repo-11", "repo-30"].map((repositoryId) => ({ githubAccountId: "a1", repositoryId })));
  });

  it("removes every link when the account lost access to everything", async () => {
    m.installations.mockResolvedValue([]);
    expect(await discoverAccount(account("a1"))).toBe(0);
    const [ops] = m.prisma.$transaction.mock.calls[0]! as [Op[]];
    expect(ops[2]!.args.where).toEqual({ githubAccountId: "a1", repositoryId: { notIn: [] } });
  });

  it("writes nothing when GitHub cannot be read", async () => {
    m.installations.mockRejectedValue(new Error("rate limited"));
    await expect(discoverAccount(account("a1"))).rejects.toThrow("rate limited");
    expect(m.prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("ensureDiscovered", () => {
  it("rediscovers only accounts never discovered or older than six hours, unless forced", async () => {
    m.installations.mockResolvedValue([]);
    const fresh = new Date(Date.now() - DISCOVERY_MAX_AGE_MS + 60_000);
    const old = new Date(Date.now() - DISCOVERY_MAX_AGE_MS - 60_000);
    m.prisma.gitHubAccount.findMany.mockResolvedValue([account("never"), account("fresh", fresh), account("old", old)]);
    const discovered = () => m.prisma.gitHubAccount.update.mock.calls.map(([a]) => (a as { where: { id: string } }).where.id).sort();

    await ensureDiscovered("u1");
    expect(m.prisma.gitHubAccount.findMany).toHaveBeenCalledWith({ where: { userId: "u1" } });
    expect(discovered()).toEqual(["never", "old"]);

    m.prisma.gitHubAccount.update.mockClear();
    await ensureDiscovered("u1", true);
    expect(discovered()).toEqual(["fresh", "never", "old"]);
  });
});

describe("pollOnce", () => {
  it("refreshes each active user from GitHub and records their notifications, carrying on past failures", async () => {
    m.activeUsers = ["u1", "u2", "u3"];
    m.failFor.add("u2");
    expect(await pollOnce()).toEqual({ refreshed: 2, failed: 1 });
    expect(m.sources).toEqual(["u1", "u2", "u3"]);
    expect(m.record.mock.calls.map(([ctx, login, pulls, stale]) => [ctx.userId, login, pulls[0].fresh, stale])).toEqual([
      ["u1", "u1-login", true, 14],
      ["u3", "u3-login", true, 14],
    ]);
  });
});

describe("startPolling", () => {
  const g = globalThis as { __prccPollTimer?: ReturnType<typeof setInterval> };
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    clearInterval(g.__prccPollTimer);
    delete g.__prccPollTimer;
    vi.useRealTimers();
  });

  it("polls on the configured interval, never overlapping a slow run, with one timer per process", async () => {
    m.activeUsers = ["u1"];
    let finish: () => void = () => {};
    m.record.mockImplementationOnce(() => new Promise<void>((r) => (finish = r)));
    startPolling();
    startPolling(); // a second start (another bundle) must not add a timer
    await vi.advanceTimersByTimeAsync(60_000);
    expect(m.sources).toEqual(["u1"]);
    await vi.advanceTimersByTimeAsync(120_000); // still running: these ticks are skipped
    expect(m.sources).toEqual(["u1"]);
    finish();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(m.sources).toEqual(["u1", "u1"]);
  });

  it.each([
    ["in demo-only mode", () => (m.demoOnly = true)],
    ["when the interval is 0", () => (m.env.POLL_INTERVAL_SECONDS = 0)],
  ])("does not poll %s", async (_when, configure) => {
    configure();
    m.activeUsers = ["u1"];
    startPolling();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(g.__prccPollTimer).toBeUndefined();
    expect(m.sources).toEqual([]);
  });
});
