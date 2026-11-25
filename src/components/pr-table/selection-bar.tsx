"use client";

import { ChevronDown, Copy, Layers, X } from "lucide-react";
import { useState } from "react";
import { BULK_LABELS, BulkDialog } from "@/components/bulk/bulk-dialog";
import { copyText } from "@/components/pr-table/row-actions";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { BULK_ACTION_TYPES, MAX_BULK, type BulkActionType } from "@/lib/validation/bulk";
import type { PullRequest } from "@/types/pr";

export interface BulkOptions {
  labels: string[];
  people: string[];
  simulated: boolean;
}

export function SelectionBar({ selected, onClear, bulk }: { selected: PullRequest[]; onClear: () => void; bulk: BulkOptions }) {
  const [action, setAction] = useState<BulkActionType | null>(null);
  // The dialog keeps the selection it was opened with, even if a refetch changes the rows meanwhile.
  const [snapshot, setSnapshot] = useState<PullRequest[]>([]);
  if (selected.length === 0 && action === null) return null;
  const open = selected.filter((p) => p.state === "OPEN");
  const tooMany = open.length > MAX_BULK;

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border bg-accent px-3 py-1.5 text-xs" role="region" aria-label="Selection">
      <span className="font-medium tabular-nums">{selected.length} selected</span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="h-7 gap-1 px-2 text-xs" disabled={open.length === 0 || tooMany}>
            <Layers className="size-3.5" aria-hidden />Bulk actions<ChevronDown className="size-3" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuLabel className="text-xs">
            {open.length} open pull request{open.length === 1 ? "" : "s"}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {BULK_ACTION_TYPES.map((t) => (
            <DropdownMenuItem
              key={t}
              onSelect={() => {
                setSnapshot(open);
                setAction(t);
              }}
            >
              {BULK_LABELS[t].title}…
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {tooMany ? <span className="text-pending">Select at most {MAX_BULK} open pull requests for bulk actions</span> : null}
      {open.length === 0 && selected.length > 0 ? <span className="text-muted-foreground">Bulk actions apply to open pull requests only</span> : null}
      <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs" onClick={() => void copyText(selected.map((p) => p.id).join("\n"), `${selected.length} reference(s)`)}>
        <Copy className="size-3.5" aria-hidden />Copy references
      </Button>
      <Button variant="ghost" size="sm" className="ml-auto h-7 gap-1 px-2 text-xs" onClick={onClear}>
        <X className="size-3.5" aria-hidden />Clear selection
      </Button>
      {action ? (
        <BulkDialog
          type={action}
          selected={snapshot}
          labels={bulk.labels}
          people={bulk.people}
          simulated={bulk.simulated}
          onClose={() => setAction(null)}
          onFinished={onClear}
        />
      ) : null}
    </div>
  );
}
