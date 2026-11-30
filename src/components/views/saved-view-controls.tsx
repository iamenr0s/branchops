"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Bookmark, BookmarkCheck } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sameFilters } from "@/lib/filters/url";
import { queryKeys } from "@/lib/query-keys";
import type { FilterState } from "@/lib/validation/filters";
import { saveViewAction, updateViewFiltersAction } from "@/server/actions/user-settings";
import type { SavedView } from "@/types/settings";

/** Save the current filters as a named view, or update the saved view being shown after changing its filters. */
export function SavedViewControls({
  filters,
  active,
  savedViews,
  onSaved,
}: {
  filters: FilterState;
  active: SavedView | null;
  savedViews: SavedView[];
  onSaved: (view: SavedView) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [pending, startTransition] = useTransition();
  const queryClient = useQueryClient();
  const modified = active !== null && !sameFilters(active.filters, filters);
  const replaces = savedViews.find((v) => v.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase());

  const done = async (view: SavedView, verb: string, simulated: boolean) => {
    toast.success(`View “${view.name}” ${verb}`, { description: simulated ? "Simulated: saved in the demo only." : undefined });
    await queryClient.invalidateQueries({ queryKey: queryKeys.pulls() });
    onSaved(view);
  };

  const save = () =>
    startTransition(async () => {
      const res = await saveViewAction({ name, filters });
      if (!res.ok) {
        toast.error("View not saved", { description: res.error });
        return;
      }
      setOpen(false);
      setName("");
      await done(res.data, replaces ? "updated" : "saved", res.simulated);
    });

  const update = () =>
    startTransition(async () => {
      if (!active) return;
      const res = await updateViewFiltersAction({ id: active.id, filters });
      if (!res.ok) {
        toast.error("View not updated", { description: res.error });
        return;
      }
      await done(res.data, "updated", res.simulated);
    });

  return (
    <div className="flex items-center gap-1.5">
      {modified ? (
        <Button variant="outline" size="sm" className="h-7 gap-1 px-2 text-xs" disabled={pending} onClick={update}>
          <BookmarkCheck className="size-3.5" aria-hidden />Update “{active.name}”
        </Button>
      ) : null}
      {active === null || modified ? (
        <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs" onClick={() => setOpen(true)}>
          <Bookmark className="size-3.5" aria-hidden />Save view
        </Button>
      ) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Save view</DialogTitle>
            <DialogDescription>Saves the current view, search and filters. Saved views appear in the sidebar and the command palette.</DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) save();
            }}
          >
            <Label htmlFor="saved-view-name" className="text-xs">Name</Label>
            <Input id="saved-view-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus required />
            {replaces ? <p className="text-xs text-pending" role="status">Replaces the filters of the existing view “{replaces.name}”.</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" size="sm" disabled={pending || !name.trim()}>{replaces ? "Replace view" : "Save view"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
