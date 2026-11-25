"use client";

import { useQueryClient } from "@tanstack/react-query";
import { FolderGit2, Lock, Search, Star } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { queryKeys } from "@/lib/query-keys";
import { MAX_IMPORTANCE } from "@/lib/validation/settings";
import { updateRepositorySettings } from "@/server/actions/repositories";
import type { RepoSettingsPatch, Repository } from "@/types/pr";

const IMPORTANCE = Array.from({ length: MAX_IMPORTANCE + 1 }, (_, i) => i);
const UNGROUPED = "Ungrouped";

function GroupInput({ repo, onSave }: { repo: Repository; onSave: (group: string | null) => void }) {
  const [value, setValue] = useState(repo.group ?? "");
  const commit = () => {
    const next = value.trim() || null;
    if (next !== repo.group) onSave(next);
  };
  return (
    <Input
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      list="repo-groups"
      maxLength={60}
      placeholder="No group"
      aria-label={`Group for ${repo.fullName}`}
      className="h-7 w-36 text-xs"
    />
  );
}

export function RepositorySettings({ repositories, simulated }: { repositories: Repository[]; simulated: boolean }) {
  const [repos, setRepos] = useState(repositories);
  const [query, setQuery] = useState("");
  const [, startTransition] = useTransition();
  const router = useRouter();
  const queryClient = useQueryClient();

  const groups = useMemo(() => [...new Set(repos.map((r) => r.group).filter((g): g is string => !!g))].sort(), [repos]);
  const sections = useMemo(() => {
    const q = query.trim().toLowerCase();
    const visible = repos.filter((r) => !q || r.fullName.toLowerCase().includes(q));
    const byGroup = new Map<string, Repository[]>();
    for (const r of visible) byGroup.set(r.group ?? UNGROUPED, [...(byGroup.get(r.group ?? UNGROUPED) ?? []), r]);
    return [...byGroup.entries()].sort(([a], [b]) => (a === UNGROUPED ? 1 : b === UNGROUPED ? -1 : a.localeCompare(b)));
  }, [repos, query]);

  const save = (repo: Repository, patch: RepoSettingsPatch) => {
    const previous = repos;
    setRepos((rs) => rs.map((r) => (r.id === repo.id ? { ...r, ...patch } : r)));
    startTransition(async () => {
      const result = await updateRepositorySettings({ repoId: repo.id, patch });
      if (!result.ok) {
        setRepos(previous);
        toast.error("Repository settings not saved", { description: result.error });
        return;
      }
      setRepos((rs) => rs.map((r) => (r.id === repo.id ? result.data : r)));
      toast.success(`${repo.fullName} updated`, { description: result.simulated ? "Simulated: demo data only." : undefined });
      await queryClient.invalidateQueries({ queryKey: queryKeys.pulls() });
      router.refresh();
    });
  };

  if (repositories.length === 0)
    return <EmptyState icon={FolderGit2} title="No repositories yet" description="Install the GitHub App on an organisation or your account, then rediscover repositories from the Accounts page." />;

  const included = repos.filter((r) => r.included).length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter repositories" aria-label="Filter repositories" className="h-8 w-64 pl-7" />
        </div>
        <p className="text-sm text-muted-foreground">
          {included} of {repos.length} included{simulated ? " · changes are simulated" : ""}
        </p>
      </div>
      <datalist id="repo-groups">
        {groups.map((g) => (
          <option key={g} value={g} />
        ))}
      </datalist>
      {sections.length === 0 ? <p className="text-sm text-muted-foreground">No repositories match “{query}”.</p> : null}
      {sections.map(([group, rows]) => (
        <section key={group} aria-label={group} className="rounded-md border">
          <h2 className="border-b bg-muted/40 px-3 py-1.5 text-xs font-medium text-muted-foreground">
            {group} <span className="tabular-nums">· {rows.length}</span>
          </h2>
          <ul className="divide-y">
            {rows.map((repo) => (
              <li key={repo.id} className="flex flex-wrap items-center gap-3 px-3 py-1.5 text-sm">
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  aria-pressed={repo.favourite}
                  aria-label={repo.favourite ? `Remove ${repo.fullName} from favourites` : `Add ${repo.fullName} to favourites`}
                  onClick={() => save(repo, { favourite: !repo.favourite })}
                >
                  <Star className={repo.favourite ? "size-4 fill-pending text-pending" : "size-4 text-muted-foreground"} aria-hidden />
                </Button>
                <span className="flex min-w-48 flex-1 items-center gap-1.5 truncate">
                  <span className="truncate font-medium">{repo.fullName}</span>
                  {repo.isPrivate ? <Lock className="size-3 text-muted-foreground" aria-label="Private" /> : null}
                </span>
                <GroupInput repo={repo} onSave={(g) => save(repo, { group: g })} />
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  Importance
                  <Select value={String(repo.importance)} onValueChange={(v) => save(repo, { importance: Number(v) })}>
                    <SelectTrigger size="sm" className="h-7 w-16 text-xs" aria-label={`Importance for ${repo.fullName}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {IMPORTANCE.map((i) => (
                        <SelectItem key={i} value={String(i)}>
                          {i}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Switch checked={repo.included} onCheckedChange={(v) => save(repo, { included: v })} aria-label={`Include ${repo.fullName}`} />
                  {repo.included ? "Included" : "Excluded"}
                </label>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
