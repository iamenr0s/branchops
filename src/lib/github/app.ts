import "server-only";
import { createAppAuth } from "@octokit/auth-app";
import { appPrivateKey, getEnv } from "@/lib/env";
import { createGitHubClient } from "@/lib/github/client";

// GitHub App authentication (JWT -> installation access tokens). Used for background work that is not
// attributed to a user (installation sync from webhooks and polling). Tokens are cached by auth-app until
// shortly before their 1h expiry and never leave the server.
let appAuth: ReturnType<typeof createAppAuth> | null = null;

function getAppAuth() {
  const env = getEnv();
  if (!env.GITHUB_APP_ID) throw new Error("GITHUB_APP_ID is not set");
  appAuth ??= createAppAuth({ appId: env.GITHUB_APP_ID, privateKey: appPrivateKey(env) });
  return appAuth;
}

export async function getInstallationClient(installationId: number) {
  const { token } = await getAppAuth()({ type: "installation", installationId });
  return createGitHubClient({ token, owner: `installation:${installationId}` });
}
