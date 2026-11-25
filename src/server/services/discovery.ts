import "server-only";
import { listUserInstallationRepos, listUserInstallations } from "@/lib/github/discovery";
import { prisma } from "@/server/db/prisma";
import { getAccountClient } from "@/server/services/github-tokens";
import type { GitHubAccount } from "@/generated/prisma/client";

export const DISCOVERY_MAX_AGE_MS = 6 * 60 * 60_000;

/** Syncs the installations and repositories this GitHub account can access (automatic discovery, §7). */
export async function discoverAccount(account: GitHubAccount): Promise<number> {
  const client = await getAccountClient(account);
  const installations = (await listUserInstallations(client)).filter((i) => !i.suspended);
  const repoIds: string[] = [];
  const installationIds: string[] = [];

  for (const inst of installations) {
    const installation = await prisma.installation.upsert({
      where: { githubInstallationId: inst.id },
      create: { githubInstallationId: inst.id, accountLogin: inst.accountLogin, accountType: inst.accountType },
      update: { accountLogin: inst.accountLogin, accountType: inst.accountType, suspendedAt: null },
    });
    installationIds.push(installation.id);
    for (const r of await listUserInstallationRepos(client, inst.id)) {
      const data = { owner: r.owner, name: r.name, fullName: r.fullName, isPrivate: r.isPrivate, archived: r.archived, defaultBranch: r.defaultBranch, installationId: installation.id };
      const repo = await prisma.repository.upsert({ where: { githubRepoId: r.id }, create: { githubRepoId: r.id, ...data }, update: data });
      repoIds.push(repo.id);
    }
  }

  await prisma.$transaction([
    prisma.gitHubAccountInstallation.deleteMany({ where: { githubAccountId: account.id, installationId: { notIn: installationIds } } }),
    prisma.gitHubAccountInstallation.createMany({ data: installationIds.map((installationId) => ({ githubAccountId: account.id, installationId })), skipDuplicates: true }),
    prisma.gitHubAccountRepository.deleteMany({ where: { githubAccountId: account.id, repositoryId: { notIn: repoIds } } }),
    prisma.gitHubAccountRepository.createMany({ data: repoIds.map((repositoryId) => ({ githubAccountId: account.id, repositoryId })), skipDuplicates: true }),
    prisma.gitHubAccount.update({ where: { id: account.id }, data: { discoveredAt: new Date() } }),
  ]);
  return repoIds.length;
}

/** Rediscovers accounts whose discovery is missing or older than the max age. */
export async function ensureDiscovered(userId: string, force = false): Promise<void> {
  const accounts = await prisma.gitHubAccount.findMany({ where: { userId } });
  const cutoff = Date.now() - DISCOVERY_MAX_AGE_MS;
  await Promise.all(accounts.filter((a) => force || !a.discoveredAt || a.discoveredAt.getTime() < cutoff).map(discoverAccount));
}
