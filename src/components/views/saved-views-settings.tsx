"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Bookmark, ExternalLink, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { SAVED_VIEW_PARAM } from "@/hooks/use-filters";
import { usePulls } from "@/hooks/use-pulls";
import { activeFilterCount } from "@/lib/filters/apply";
import { toSearchParams } from "@/lib/filters/url";
import { VIEWS } from "@/lib/filters/views";
import { queryKeys } from "@/lib/query-keys";
import { deleteViewAction, renameViewAction } from "@/server/actions/user-settings";
import type { SavedView } from "@/types/settings";

function describe(v: SavedView): string {
  const n = activeFilterCount(v.filters);
  return [VIEWS[v.filters.view].label, v.filters.q ? `search “${v.filters.q}”` : null, n ? `${n} filter${n === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ");
}

function NameInput({ view, onRename }: { view: SavedView; onRename: (name: string) => Promise<boolean> }) {
  const [value, setValue] = useState(view.name);
  const commit = () => {
    const next = value.trim();
    if (!next) setValue(view.name);
    else if (next !== view.name) void onRename(next).then((ok) => !ok && setValue(view.name));
  };
  return (
    <Input
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setValue(view.name);
      }}
      maxLength={60}
      aria-label={`Name of saved view ${view.name}`}
      className="h-7 w-56 text-sm"
    />
  );
}

/** Rename, open and delete saved views (§4). Views are created from the dashboard ("Save view"). */
export function SavedViewsSettings() {
  const { data, isPending, isError, error, refetch } = usePulls();
  const queryClient = useQueryClient();
  const [pending, startTransition] = useTransition();

  if (isPending) return <Skeleton className="h-32 w-full" />;
  if (isError || !data) return <ErrorState title="Saved views could not be loaded" message={error?.message ?? "No data"} onRetry={() => void refetch()} />;
  if (data.savedViews.length === 0)
    return (
      <EmptyState
        icon={Bookmark}
        title="No saved views yet"
        description="Set up filters and a search on the dashboard, then choose “Save view”. Saved views appear in the sidebar and the command palette."
        action={<Button size="sm" variant="outline" asChild><Link href="/">Go to the dashboard</Link></Button>}
      />
    );

  const after = async (ok: boolean, message: string, error: string | undefined, simulated: boolean) => {
    if (!ok) {
      toast.error("Saved view not changed", { description: error });
      return;
    }
    toast.success(message, { description: simulated ? "Simulated: saved in the demo only." : undefined });
    await queryClient.invalidateQueries({ queryKey: queryKeys.pulls() });
  };

  return (
    <ul className="divide-y rounded-md border" aria-label="Saved views">
      {data.savedViews.map((v) => {
        const search = toSearchParams(v.filters);
        search.set(SAVED_VIEW_PARAM, v.id);
        return (
          <li key={v.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
            <NameInput
              key={v.name}
              view={v}
              onRename={async (name) => {
                const res = await renameViewAction({ id: v.id, name });
                await after(res.ok, `Renamed to “${name}”`, res.ok ? undefined : res.error, res.ok && res.simulated);
                return res.ok;
              }}
            />
            <span className="min-w-40 flex-1 text-xs text-muted-foreground">{describe(v)}</span>
            <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" asChild>
              <Link href={`/?${search.toString()}`}><ExternalLink className="size-3.5" aria-hidden />Open</Link>
            </Button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs text-failure" disabled={pending} aria-label={`Delete saved view ${v.name}`}>
                  <Trash2 className="size-3.5" aria-hidden />Delete
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete “{v.name}”?</AlertDialogTitle>
                  <AlertDialogDescription>The saved view is removed for you. Pull requests are not affected.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    className={buttonVariants({ variant: "destructive" })}
                    onClick={() =>
                      startTransition(async () => {
                        const res = await deleteViewAction({ id: v.id });
                        await after(res.ok, `Deleted “${v.name}”`, res.ok ? undefined : res.error, res.ok && res.simulated);
                      })
                    }
                  >
                    Delete view
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </li>
        );
      })}
    </ul>
  );
}
