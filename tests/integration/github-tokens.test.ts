import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decrypt, encrypt } from "@/lib/crypto/encryption";
import { GitHubError } from "@/lib/github/errors";
import { tokenContext } from "@/server/services/github-accounts";
import { getUserAccessToken } from "@/server/services/github-tokens";
import type { GitHubAccount } from "@/generated/prisma/client";

const state = vi.hoisted(() => {
  process.env.ENCRYPTION_KEYS = `test:${Buffer.alloc(32, 7).toString("base64")}`;
  return { row: null as unknown as GitHubAccount, upserts: [] as unknown[] };
});
// One stored account row: the refresh re-reads it and writes the new token pair back.
vi.mock("@/server/db/prisma", () => ({
  prisma: {
    gitHubAccount: {
      findUniqueOrThrow: async () => state.row,
      upsert: async (args: { update: Partial<GitHubAccount> }) => {
        state.upserts.push(args);
        state.row = { ...state.row, ...args.update };
        return state.row;
      },
    },
  },
}));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ AUTH_GITHUB_ID: "Iv1.client", AUTH_GITHUB_SECRET: "client-secret" }) }));

const MIN = 60_000;
const enc = (token: string, kind: "access" | "refresh") => encrypt(token, tokenContext("u1", 42, kind));
const at = (msFromNow: number) => new Date(Date.now() + msFromNow);
function account(overrides: Partial<GitHubAccount> = {}): GitHubAccount {
  return {
    id: "acc1", userId: "u1", githubUserId: 42, login: "alice", avatarUrl: null, createdAt: new Date(), updatedAt: new Date(), discoveredAt: null,
    accessTokenEnc: enc("ghu_old", "access"), refreshTokenEnc: enc("ghr_old", "refresh"),
    tokenExpiresAt: at(2 * MIN), refreshTokenExpiresAt: at(30 * 24 * 60 * MIN),
    ...overrides,
  } as GitHubAccount;
}

let fetchMock: ReturnType<typeof vi.fn>;
function github(body: unknown, status = 200) {
  fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetchMock);
}
const refreshed = { access_token: "ghu_new", refresh_token: "ghr_new", expires_in: 28_800, refresh_token_expires_in: 15_897_600 };

beforeEach(() => {
  state.upserts = [];
  github(refreshed);
});
afterEach(() => vi.unstubAllGlobals());

describe("getUserAccessToken", () => {
  it("returns the stored token while it has more than five minutes left, without calling GitHub", async () => {
    state.row = account({ tokenExpiresAt: at(10 * MIN) });
    expect(await getUserAccessToken(state.row)).toBe("ghu_old");
    state.row = account({ tokenExpiresAt: null }); // non-expiring token
    expect(await getUserAccessToken(state.row)).toBe("ghu_old");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refreshes a token about to expire and stores the new pair encrypted", async () => {
    state.row = account();
    expect(await getUserAccessToken(state.row)).toBe("ghu_new");

    const [url, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
    expect(url).toBe("https://github.com/login/oauth/access_token");
    expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({
      client_id: "Iv1.client", client_secret: "client-secret", grant_type: "refresh_token", refresh_token: "ghr_old",
    });
    expect(state.upserts).toHaveLength(1);
    expect(state.row.accessTokenEnc).not.toContain("ghu_new");
    expect(decrypt(state.row.accessTokenEnc, tokenContext("u1", 42, "access"))).toBe("ghu_new");
    expect(decrypt(state.row.refreshTokenEnc!, tokenContext("u1", 42, "refresh"))).toBe("ghr_new");
    expect(state.row.tokenExpiresAt!.getTime()).toBeCloseTo(Date.now() + 28_800_000, -4);
  });

  it("refreshes once when several requests need the token at the same time", async () => {
    state.row = account();
    const tokens = await Promise.all([getUserAccessToken(state.row), getUserAccessToken(state.row), getUserAccessToken(state.row)]);
    expect(tokens).toEqual(["ghu_new", "ghu_new", "ghu_new"]);
    expect(fetchMock).toHaveBeenCalledTimes(1); // refresh tokens are single-use
  });

  it("uses a token another request already refreshed instead of refreshing again", async () => {
    const stale = account();
    state.row = account({ accessTokenEnc: enc("ghu_fresh", "access"), tokenExpiresAt: at(8 * 60 * MIN) });
    expect(await getUserAccessToken(stale)).toBe("ghu_fresh");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["no refresh token is stored", { refreshTokenEnc: null }, "token expired and no refresh token"],
    ["the refresh token has expired", { refreshTokenExpiresAt: at(-MIN) }, "refresh token expired"],
  ])("asks the user to reconnect when %s", async (_why, overrides, message) => {
    state.row = account(overrides);
    const err = await getUserAccessToken(state.row).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GitHubError);
    expect(err).toMatchObject({ code: "UNAUTHORIZED", message: expect.stringContaining(message) });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not echo GitHub's refusal, stores nothing, and tries again on the next request", async () => {
    state.row = account();
    github({ error: "bad_refresh_token", error_description: "The refresh token passed is incorrect or expired." });
    const err = await getUserAccessToken(state.row).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "UNAUTHORIZED" });
    expect(String((err as Error).message)).not.toMatch(/bad_refresh_token|incorrect/);
    expect(state.upserts).toEqual([]);

    github(refreshed);
    expect(await getUserAccessToken(state.row)).toBe("ghu_new");
  });

  it("refuses a reply that is not JSON", async () => {
    state.row = account();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>bad gateway</html>", { status: 200 })));
    await expect(getUserAccessToken(state.row)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(state.upserts).toEqual([]);
  });

  // GitHub Apps with token expiry turned off return only an access token.
  it("stores a token without expiry or refresh token as non-expiring", async () => {
    state.row = account();
    github({ access_token: "ghu_forever" });
    expect(await getUserAccessToken(state.row)).toBe("ghu_forever");
    expect(state.row).toMatchObject({ refreshTokenEnc: null, tokenExpiresAt: null, refreshTokenExpiresAt: null });
  });

  it("refuses a failed HTTP response from GitHub", async () => {
    state.row = account();
    github({ access_token: "ghu_ignored" }, 500);
    await expect(getUserAccessToken(state.row)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(state.upserts).toEqual([]);
  });
});
