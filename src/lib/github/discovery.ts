import "server-only";
import type { Octokit } from "@octokit/core";

const PER_PAGE = 100;
const MAX_PAGES = 50; // 5,000 items: a safety stop, not an expected size

export interface DiscoveredInstallation {
  id: number;
  accountLogin: string;
  accountType: "USER" | "ORGANIZATION";
  suspended: boolean;
}

export interface DiscoveredRepository {
  id: number;
  owner: string;
  name: string;
  fullName: string;
  isPrivate: boolean;
  archived: boolean;
  defaultBranch: string;
}

/** Installations of this GitHub App the user can access (user access token only). */
export async function listUserInstallations(client: Octokit): Promise<DiscoveredInstallation[]> {
  const out: DiscoveredInstallation[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { data } = await client.request("GET /user/installations", { per_page: PER_PAGE, page });
    for (const i of data.installations) {
      const account = i.account as { login?: string; slug?: string } | null;
      out.push({
        id: i.id,
        accountLogin: account?.login ?? account?.slug ?? String(i.id),
        accountType: i.target_type === "Organization" ? "ORGANIZATION" : "USER",
        suspended: Boolean(i.suspended_at),
      });
    }
    if (data.installations.length < PER_PAGE) break;
  }
  return out;
}

/** Repositories in an installation that this user can access. */
export async function listUserInstallationRepos(client: Octokit, installationId: number): Promise<DiscoveredRepository[]> {
  const out: DiscoveredRepository[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { data } = await client.request("GET /user/installations/{installation_id}/repositories", {
      installation_id: installationId,
      per_page: PER_PAGE,
      page,
    });
    for (const r of data.repositories) {
      out.push({
        id: Number(r.id),
        owner: r.owner.login,
        name: r.name,
        fullName: r.full_name,
        isPrivate: r.private,
        archived: Boolean(r.archived),
        defaultBranch: r.default_branch ?? "main",
      });
    }
    if (data.repositories.length < PER_PAGE) break;
  }
  return out;
}
