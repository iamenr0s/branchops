import "server-only";
import { PrismaAdapter } from "@auth/prisma-adapter";
import NextAuth, { type NextAuthConfig } from "next-auth";
import type { Adapter } from "next-auth/adapters";
import GitHub from "next-auth/providers/github";
import { getEnv, isGitHubConfigured } from "@/lib/env";
import { prisma } from "@/server/db/prisma";
import { forgetUser } from "@/server/cache";
import { saveGitHubAccount } from "@/server/services/github-accounts";

declare module "next-auth" {
  interface Session {
    user: { id: string; name?: string | null; email?: string | null; image?: string | null };
  }
}

/** Auth.js stores raw OAuth tokens on Account by default; we keep them only encrypted on GitHubAccount. */
function withoutPlaintextTokens(adapter: Adapter): Adapter {
  return {
    ...adapter,
    linkAccount: (account) =>
      adapter.linkAccount!({ ...account, access_token: undefined, refresh_token: undefined, id_token: undefined }),
  };
}

const env = getEnv();

const config: NextAuthConfig = {
  adapter: withoutPlaintextTokens(PrismaAdapter(prisma)),
  session: { strategy: "database" },
  trustHost: true,
  pages: { signIn: "/sign-in", error: "/sign-in" },
  providers: isGitHubConfigured(env)
    ? [
        // The GitHub App's own OAuth credentials: tokens are user-to-server tokens limited to the app's
        // permissions and the installations the user can access.
        GitHub({
          clientId: env.AUTH_GITHUB_ID,
          clientSecret: env.AUTH_GITHUB_SECRET,
          // Lets a signed-in user pick a different GitHub account when connecting another one.
          authorization: { params: { prompt: "select_account" } },
          // Auth.js defaults to PKCE only; state as well is defence in depth against login CSRF.
          checks: ["pkce", "state"],
        }),
      ]
    : [],
  callbacks: {
    session({ session, user }) {
      session.user.id = user.id;
      return session;
    },
  },
  events: {
    signOut(message) {
      if ("session" in message && message.session?.userId) forgetUser(message.session.userId);
    },
    // Fires for every sign-in, including linking an extra GitHub account while signed in.
    async signIn({ user, account, profile }) {
      if (account?.provider !== "github" || !user.id || !account.access_token || !profile) return;
      const p = profile as { id?: number | string; login?: string; avatar_url?: string };
      const refreshIn = Number((account as Record<string, unknown>).refresh_token_expires_in);
      await saveGitHubAccount(
        user.id,
        { githubUserId: Number(p.id ?? account.providerAccountId), login: String(p.login ?? ""), avatarUrl: p.avatar_url ?? null },
        {
          accessToken: account.access_token,
          refreshToken: account.refresh_token ?? null,
          expiresAt: account.expires_at ? new Date(account.expires_at * 1000) : null,
          refreshTokenExpiresAt: Number.isFinite(refreshIn) && refreshIn > 0 ? new Date(Date.now() + refreshIn * 1000) : null,
        },
      );
    },
  },
};

export const { handlers, auth, signIn, signOut } = NextAuth(config);
