"use client";

import { Columns3, Rows2, Rows4 } from "lucide-react";
import { COLUMN_LABELS } from "@/components/pr-table/columns";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Density } from "@/lib/preferences";
import type { PrTable } from "@/components/pr-table/table-features";

export const GROUP_OPTIONS = [
  ["none", "No grouping"],
  ["repo", "Repository"],
  ["org", "Organisation"],
  ["author", "Author"],
  ["category", "Category"],
  ["readiness", "Merge readiness"],
  ["review", "Review status"],
  ["ci", "CI status"],
] as const;
export type GroupBy = (typeof GROUP_OPTIONS)[number][0];

export function TableToolbar({
  table,
  title,
  total,
  groupBy,
  onGroupBy,
  density,
  onDensity,
}: {
  table: PrTable;
  title: string;
  total: number;
  groupBy: GroupBy;
  onGroupBy: (g: GroupBy) => void;
  density: Density;
  onDensity: (d: Density) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <h1 className="text-sm font-semibold">
        {title} <span className="font-normal text-muted-foreground tabular-nums">{total}</span>
      </h1>
      <div className="ml-auto flex items-center gap-1.5">
        <Select value={groupBy} onValueChange={(v) => onGroupBy(v as GroupBy)}>
          <SelectTrigger size="sm" className="h-7! text-xs" aria-label="Group by">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {GROUP_OPTIONS.map(([value, label]) => (
              <SelectItem key={value} value={value}>{value === "none" ? label : `Group: ${label}`}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-7 gap-1 px-2 text-xs">
              <Columns3 className="size-3.5" aria-hidden />Columns
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel className="text-xs">Visible columns</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {table.getAllLeafColumns().filter((c) => c.getCanHide()).map((c) => (
              <DropdownMenuCheckboxItem key={c.id} checked={c.getIsVisible()} onCheckedChange={(v) => c.toggleVisibility(!!v)} onSelect={(e) => e.preventDefault()}>
                {COLUMN_LABELS[c.id] ?? c.id}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          variant="outline"
          size="sm"
          className="h-7 gap-1 px-2 text-xs"
          onClick={() => onDensity(density === "compact" ? "comfortable" : "compact")}
          aria-label={`Density: ${density}. Switch to ${density === "compact" ? "comfortable" : "compact"} (D)`}
        >
          {density === "compact" ? <Rows4 className="size-3.5" aria-hidden /> : <Rows2 className="size-3.5" aria-hidden />}
          {density === "compact" ? "Compact" : "Comfortable"}
        </Button>
      </div>
    </div>
  );
}
