import { Building2, ExternalLink, Plus, User } from "lucide-react";
import Link from "next/link";
import { RediscoverButton } from "@/components/settings/rediscover-button";
import { RelativeTime } from "@/components/shared/relative-time";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Button } from "@/components/ui/button";
import { getDataSource } from "@/lib/data-source/factory";
import { getEnv } from "@/lib/env";
import { connectGitHubAccount } from "@/server/actions/session";

export const dynamic = "force-dynamic";

export default async function AccountsSettingsPage() {
  const source = await getDataSource();
  const connections = await source.listConnections();
  const live = source.mode === "github";
  const appSlug = getEnv().GITHUB_APP_SLUG;
  const now = new Date();

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold">Accounts</h1>
          <p className="text-sm text-muted-foreground">
            {live
              ? "Connected GitHub accounts and the organisations where the GitHub App is installed. Repositories are discovered automatically."
              : "Demo mode uses one simulated GitHub identity. Sign in with GitHub to connect real accounts."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <RediscoverButton />
          {live && appSlug ? (
            <Button asChild variant="outline" size="sm" className="gap-1.5">
              <a href={`https://github.com/apps/${encodeURIComponent(appSlug)}/installations/new`} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="size-3.5" aria-hidden />Install on an organisation
              </a>
            </Button>
          ) : null}
          {live ? (
            <form action={connectGitHubAccount}>
              <Button type="submit" size="sm" className="gap-1.5">
                <Plus className="size-3.5" aria-hidden />Connect another account
              </Button>
            </form>
          ) : null}
        </div>
      </div>

      {connections.map((c) => (
        <section key={c.login} aria-label={`GitHub account ${c.login}`} className="rounded-md border">
          <header className="flex flex-wrap items-center gap-2 border-b px-3 py-2 text-sm">
            <UserAvatar user={{ login: c.login, name: null, avatarUrl: c.avatarUrl, isBot: false }} className="size-6" />
            <span className="font-medium">{c.login}</span>
            {!live ? <span className="rounded border px-1.5 text-xs text-muted-foreground">Simulated</span> : null}
            <span className="ml-auto flex flex-wrap gap-3 text-xs text-muted-foreground">
              {c.rateLimit ? (
                <span>
                  API: {c.rateLimit.remaining.toLocaleString()}/{c.rateLimit.limit.toLocaleString()} left · resets <RelativeTime iso={c.rateLimit.resetAt} now={now} />
                </span>
              ) : null}
              <span>{c.lastDiscoveredAt ? <>Discovered <RelativeTime iso={c.lastDiscoveredAt} now={now} /></> : "Discovery pending"}</span>
            </span>
          </header>
          {c.installations.length === 0 ? (
            <p className="px-3 py-3 text-sm text-muted-foreground">
              No installations visible to this account. Install the GitHub App on your account or an organisation, then rediscover.
            </p>
          ) : (
            <ul className="divide-y">
              {c.installations.map((i) => (
                <li key={i.login} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                  {i.kind === "ORGANIZATION" ? <Building2 className="size-4 text-muted-foreground" aria-label="Organisation" /> : <User className="size-4 text-muted-foreground" aria-label="Personal account" />}
                  <span className="font-medium">{i.login}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">{i.repositoryCount} {i.repositoryCount === 1 ? "repository" : "repositories"}</span>
                  <Link href={`/?org=${encodeURIComponent(i.login)}`} className="ml-auto rounded text-xs underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                    View pull requests
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}

      <p className="text-sm text-muted-foreground">
        Manage which repositories are shown on the <Link href="/settings/repositories" className="underline underline-offset-2">Repositories</Link> page.
      </p>
    </div>
  );
}
