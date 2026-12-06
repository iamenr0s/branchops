import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextAuthConfig } from "next-auth";
import type { Adapter, AdapterAccount } from "next-auth/adapters";

// Captures the config src/server/auth.ts hands to Auth.js, so its callbacks and options can be checked directly.
const s = vi.hoisted(() => ({
  config: null as NextAuthConfig | null,
  configured: true,
  linkAccount: vi.fn(),
  save: vi.fn(),
  forget: vi.fn(),
}));
vi.mock("next-auth", () => ({ default: (config: NextAuthConfig) => ((s.config = config), { handlers: {}, auth: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }) }));
vi.mock("next-auth/providers/github", () => ({ default: (options: Record<string, unknown>) => ({ id: "github", options }) }));
vi.mock("@auth/prisma-adapter", () => ({ PrismaAdapter: () => ({ createUser: vi.fn(), linkAccount: s.linkAccount }) }));
vi.mock("@/server/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/env", () => ({
  getEnv: () => ({ AUTH_GITHUB_ID: "Iv1.client", AUTH_GITHUB_SECRET: "client-secret" }),
  isGitHubConfigured: () => s.configured,
}));
vi.mock("@/server/cache", () => ({ forgetUser: s.forget }));
vi.mock("@/server/services/github-accounts", () => ({ saveGitHubAccount: s.save }));

async function loadConfig(configured = true) {
  s.configured = configured;
  vi.resetModules();
  await import("@/server/auth");
  return s.config!;
}
type SignInEvent = NonNullable<NonNullable<NextAuthConfig["events"]>["signIn"]>;
const signInEvent = async (args: Partial<Parameters<SignInEvent>[0]>) => (await loadConfig()).events!.signIn!(args as Parameters<SignInEvent>[0]);
const githubAccount = (overrides: Partial<AdapterAccount> & Record<string, unknown> = {}) =>
  ({ provider: "github", type: "oauth", providerAccountId: "4242", access_token: "ghu_token", refresh_token: "ghr_token", expires_at: 1_800_000_000, refresh_token_expires_in: 15_897_600, ...overrides }) as AdapterAccount;

beforeEach(() => vi.clearAllMocks());

describe("Auth.js configuration", () => {
  it("keeps database sessions, the app's sign-in page, and GitHub with PKCE and state", async () => {
    const config = await loadConfig();
    expect(config.session).toEqual({ strategy: "database" });
    expect(config.pages).toEqual({ signIn: "/sign-in", error: "/sign-in" });
    const [github] = config.providers as unknown as { id: string; options: Record<string, unknown> }[];
    expect(github!.options).toMatchObject({
      clientId: "Iv1.client",
      clientSecret: "client-secret",
      checks: ["pkce", "state"],
      authorization: { params: { prompt: "select_account" } },
    });
  });

  it("offers no providers until GitHub is configured", async () => {
    expect((await loadConfig(false)).providers).toEqual([]);
  });

  it("never stores OAuth tokens in plain text on the Auth.js account row", async () => {
    const adapter = (await loadConfig()).adapter as Adapter;
    await adapter.linkAccount!({ ...githubAccount(), id_token: "jwt", userId: "u1" });
    const stored = s.linkAccount.mock.calls[0]![0] as AdapterAccount;
    expect(stored).toMatchObject({ provider: "github", providerAccountId: "4242", userId: "u1" });
    expect(stored.access_token).toBeUndefined();
    expect(stored.refresh_token).toBeUndefined();
    expect(stored.id_token).toBeUndefined();
  });

  it("puts the user id on the session", async () => {
    const config = await loadConfig();
    const session = config.callbacks!.session!({ session: { user: {} }, user: { id: "u1" } } as never) as { user: { id: string } };
    expect(session.user.id).toBe("u1");
  });

  it("forgets the user's cached data on sign-out", async () => {
    const config = await loadConfig();
    await config.events!.signOut!({ session: { userId: "u1" } } as never);
    expect(s.forget).toHaveBeenCalledWith("u1");
    await config.events!.signOut!({ token: null } as never);
    expect(s.forget).toHaveBeenCalledTimes(1);
  });
});

describe("GitHub sign-in", () => {
  it("saves the GitHub account with its tokens and their expiry", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-01T00:00:00Z") });
    // GitHub sends a numeric id; Auth.js types it as a string.
    await signInEvent({ user: { id: "u1" }, account: githubAccount(), profile: { id: 4242, login: "alice", avatar_url: "https://a/x" } as never });
    vi.useRealTimers();
    expect(s.save).toHaveBeenCalledWith("u1", { githubUserId: 4242, login: "alice", avatarUrl: "https://a/x" }, {
      accessToken: "ghu_token",
      refreshToken: "ghr_token",
      expiresAt: new Date(1_800_000_000_000),
      refreshTokenExpiresAt: new Date(Date.parse("2026-12-01T00:00:00Z") + 15_897_600_000),
    });
  });

  it("falls back to the provider account id, and stores non-expiring tokens without expiry", async () => {
    await signInEvent({
      user: { id: "u1" },
      account: githubAccount({ expires_at: undefined, refresh_token: undefined, refresh_token_expires_in: undefined }),
      profile: { login: "alice" },
    });
    expect(s.save).toHaveBeenCalledWith("u1", { githubUserId: 4242, login: "alice", avatarUrl: null }, {
      accessToken: "ghu_token", refreshToken: null, expiresAt: null, refreshTokenExpiresAt: null,
    });
  });

  it.each([
    ["another provider", { user: { id: "u1" }, account: githubAccount({ provider: "google" }), profile: { id: 1 } }],
    ["no user id", { user: {}, account: githubAccount(), profile: { id: 1 } }],
    ["no access token", { user: { id: "u1" }, account: githubAccount({ access_token: undefined }), profile: { id: 1 } }],
    ["no profile", { user: { id: "u1" }, account: githubAccount() }],
  ])("saves nothing with %s", async (_what, args) => {
    await signInEvent(args as never);
    expect(s.save).not.toHaveBeenCalled();
  });
});
