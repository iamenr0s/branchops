"use client";

import { Copy, X } from "lucide-react";
import { copyText } from "@/components/pr-table/row-actions";
import { Button } from "@/components/ui/button";
import type { PullRequest } from "@/types/pr";

export function SelectionBar({ selected, onClear }: { selected: PullRequest[]; onClear: () => void }) {
  if (selected.length === 0) return null;
  return (
    <div className="flex items-center gap-2 rounded-md border bg-accent px-3 py-1.5 text-xs" role="region" aria-label="Selection">
      <span className="font-medium tabular-nums">{selected.length} selected</span>
      <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs" onClick={() => void copyText(selected.map((p) => p.id).join("\n"), `${selected.length} reference(s)`)}>
        <Copy className="size-3.5" aria-hidden />Copy references
      </Button>
      <Button variant="ghost" size="sm" className="ml-auto h-7 gap-1 px-2 text-xs" onClick={onClear}>
        <X className="size-3.5" aria-hidden />Clear selection
      </Button>
    </div>
  );
}
