import "server-only";
import { encrypt } from "@/lib/crypto/encryption";
import { prisma } from "@/server/db/prisma";

/** AAD context binding a token ciphertext to its owner and purpose. */
export const tokenContext = (userId: string, githubUserId: number, kind: "access" | "refresh") =>
  `github-account:${userId}:${githubUserId}:${kind}`;

export interface GitHubTokenSet {
  accessToken: string;
  refreshToken?: string | null;
  /** Absolute expiry; null for non-expiring tokens. */
  expiresAt?: Date | null;
  refreshTokenExpiresAt?: Date | null;
}

export async function saveGitHubAccount(
  userId: string,
  identity: { githubUserId: number; login: string; avatarUrl: string | null },
  tokens: GitHubTokenSet,
) {
  const data = {
    login: identity.login,
    avatarUrl: identity.avatarUrl,
    accessTokenEnc: encrypt(tokens.accessToken, tokenContext(userId, identity.githubUserId, "access")),
    refreshTokenEnc: tokens.refreshToken ? encrypt(tokens.refreshToken, tokenContext(userId, identity.githubUserId, "refresh")) : null,
    tokenExpiresAt: tokens.expiresAt ?? null,
    refreshTokenExpiresAt: tokens.refreshTokenExpiresAt ?? null,
  };
  return prisma.gitHubAccount.upsert({
    where: { userId_githubUserId: { userId, githubUserId: identity.githubUserId } },
    create: { userId, githubUserId: identity.githubUserId, ...data },
    update: { ...data, discoveredAt: null },
  });
}
