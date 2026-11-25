import "server-only";
import { decrypt } from "@/lib/crypto/encryption";
import { getEnv } from "@/lib/env";
import { createGitHubClient } from "@/lib/github/client";
import { GitHubError } from "@/lib/github/errors";
import { prisma } from "@/server/db/prisma";
import { saveGitHubAccount, tokenContext } from "@/server/services/github-accounts";
import type { GitHubAccount } from "@/generated/prisma/client";

const REFRESH_MARGIN_MS = 5 * 60_000;
// Refresh tokens are single-use: concurrent refreshes would invalidate each other, so one per account.
// On globalThis: Next.js bundles route handlers, server actions and pages separately, so module-level state
// would exist once per bundle instead of once per process.
const gt = globalThis as unknown as { __prccRefreshing?: Map<string, Promise<string>> };
const refreshing = (gt.__prccRefreshing ??= new Map());

async function refreshAccessToken(account: GitHubAccount): Promise<string> {
  const env = getEnv();
  if (!account.refreshTokenEnc) throw new GitHubError("UNAUTHORIZED", 401, "token expired and no refresh token");
  if (account.refreshTokenExpiresAt && account.refreshTokenExpiresAt.getTime() < Date.now())
    throw new GitHubError("UNAUTHORIZED", 401, "refresh token expired");
  const refreshToken = decrypt(account.refreshTokenEnc, tokenContext(account.userId, account.githubUserId, "refresh"));
  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.AUTH_GITHUB_ID ?? "",
      client_secret: env.AUTH_GITHUB_SECRET ?? "",
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || typeof body.access_token !== "string") {
    // Error codes are not echoed: they can reference the request. The user must reconnect.
    throw new GitHubError("UNAUTHORIZED", res.status, "token refresh failed");
  }
  const expiresIn = Number(body.expires_in);
  const refreshIn = Number(body.refresh_token_expires_in);
  // Store the new access + refresh pair in one write (the old refresh token is now invalid).
  await saveGitHubAccount(
    account.userId,
    { githubUserId: account.githubUserId, login: account.login, avatarUrl: account.avatarUrl },
    {
      accessToken: body.access_token,
      refreshToken: typeof body.refresh_token === "string" ? body.refresh_token : null,
      expiresAt: Number.isFinite(expiresIn) && expiresIn > 0 ? new Date(Date.now() + expiresIn * 1000) : null,
      refreshTokenExpiresAt: Number.isFinite(refreshIn) && refreshIn > 0 ? new Date(Date.now() + refreshIn * 1000) : null,
    },
  );
  return body.access_token;
}

/** A valid user access token for the account, refreshing it first when it is about to expire. */
export async function getUserAccessToken(account: GitHubAccount): Promise<string> {
  const expiring = account.tokenExpiresAt && account.tokenExpiresAt.getTime() - REFRESH_MARGIN_MS < Date.now();
  if (!expiring) return decrypt(account.accessTokenEnc, tokenContext(account.userId, account.githubUserId, "access"));
  let pending = refreshing.get(account.id);
  if (!pending) {
    // Re-read inside the lock: another request may have refreshed already.
    pending = prisma.gitHubAccount
      .findUniqueOrThrow({ where: { id: account.id } })
      .then((fresh) =>
        fresh.tokenExpiresAt && fresh.tokenExpiresAt.getTime() - REFRESH_MARGIN_MS < Date.now()
          ? refreshAccessToken(fresh)
          : decrypt(fresh.accessTokenEnc, tokenContext(fresh.userId, fresh.githubUserId, "access")),
      )
      .finally(() => refreshing.delete(account.id));
    refreshing.set(account.id, pending);
  }
  return pending;
}

export async function getAccountClient(account: GitHubAccount) {
  return createGitHubClient({ token: await getUserAccessToken(account), owner: `account:${account.id}` });
}
