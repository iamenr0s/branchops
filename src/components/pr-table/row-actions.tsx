"use client";

import { Copy, ExternalLink, FolderGit2, MoreHorizontal, User } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { FilterState } from "@/lib/validation/filters";
import type { PullRequest } from "@/types/pr";

export async function copyText(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`Copied ${what}`);
  } catch {
    toast.error("Clipboard is unavailable in this browser context");
  }
}

export function RowActions({ pr, onPatchFilters }: { pr: PullRequest; onPatchFilters: (p: Partial<FilterState>) => void }) {
  // Live PRs open on GitHub; demo PRs have no URL, so open this app's deep link instead.
  const href = pr.url ?? `?pr=${encodeURIComponent(pr.id)}`;
  const label = pr.url ? "Open on GitHub in a new tab" : "Open in a new tab";
  return (
    <div className="flex items-center justify-end">
      <Button variant="ghost" size="icon" className="size-7" asChild>
        <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${label}: ${pr.repoFullName}#${pr.number}`} title={label}>
          <ExternalLink className="size-4" aria-hidden />
        </a>
      </Button>
      <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-7" aria-label={`Actions for ${pr.repoFullName}#${pr.number}`}>
          <MoreHorizontal className="size-4" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => void copyText(pr.id, "reference")}>
          <Copy aria-hidden />Copy reference
        </DropdownMenuItem>
        {pr.url ? (
          <DropdownMenuItem asChild>
            <a href={pr.url} target="_blank" rel="noopener noreferrer">
              <ExternalLink aria-hidden />Open on GitHub
            </a>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => onPatchFilters({ repos: [pr.repoFullName] })}>
          <FolderGit2 aria-hidden />Only this repository
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onPatchFilters({ authors: [pr.author.login] })}>
          <User aria-hidden />Only PRs by {pr.author.login}
        </DropdownMenuItem>
      </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
