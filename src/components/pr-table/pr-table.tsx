"use client";

import {
  flexRender,
  useTable,
  type ExpandedState,
  type RowSelectionState,
  type SortingState,
  type Updater,
  type ColumnVisibilityState,
} from "@tanstack/react-table";
import { cn } from "cn";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight, GitPullRequest } from "lucide-react";
import { useMemo, useState } from "react";
import { buildColumns, GROUP_VALUE_LABEL, type PrScores } from "@/components/pr-table/columns";
import { SelectionBar, type BulkOptions } from "@/components/pr-table/selection-bar";
import { PAGE_SIZES, TablePagination } from "@/components/pr-table/table-pagination";
import { prTableFeatures } from "@/components/pr-table/table-features";
import { GROUP_OPTIONS, TableToolbar, type GroupBy } from "@/components/pr-table/table-toolbar";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useLocalStorage } from "@/hooks/use-local-storage";
import { activeFilterCount } from "@/lib/filters/apply";
import { VIEWS } from "@/lib/filters/views";
import { PREF_KEYS, type Density } from "@/lib/preferences";
import type { FilterState } from "@/lib/validation/filters";
import type { PullRequest } from "@/types/pr";

const resolve = <T,>(updater: Updater<T>, prev: T): T => (typeof updater === "function" ? (updater as (p: T) => T)(prev) : updater);

// Quick actions stay in view when the table scrolls sideways on narrower screens.
const STICKY_ACTIONS = "sticky right-0 z-10 bg-background shadow-[-1px_0_0_var(--border)]";

export function PrTable({
  rows,
  now,
  filters,
  onPatchFilters,
  onClearFilters,
  scores,
  bulk,
  title,
}: {
  rows: PullRequest[];
  now: Date;
  filters: FilterState;
  onPatchFilters: (p: Partial<FilterState>) => void;
  onClearFilters: () => void;
  scores: PrScores;
  bulk: BulkOptions;
  /** Heading override, e.g. the name of the saved view being shown. */
  title?: string;
}) {
  const [density, setDensity] = useLocalStorage<Density>(PREF_KEYS.density, "compact");
  const [visibility, setVisibility] = useLocalStorage<ColumnVisibilityState>(PREF_KEYS.columns, {
    org: false,
    author: false,
    branches: false,
    category: false,
    conversations: false,
    changes: false,
    created: false,
  });
  const [storedGroup, setGroupBy] = useLocalStorage<GroupBy>(PREF_KEYS.groupBy, "none");
  const [storedPageSize, setPageSize] = useLocalStorage<number>(PREF_KEYS.pageSize, 25);
  const groupBy = GROUP_OPTIONS.some(([v]) => v === storedGroup) ? storedGroup : "none";
  const pageSize = (PAGE_SIZES as readonly number[]).includes(storedPageSize) ? storedPageSize : 25;

  const [sorting, setSorting] = useState<SortingState>([{ id: "updated", desc: true }]);
  const [rawPageIndex, setPageIndex] = useState(0);
  // Reset to page 1 when the filters change (not on background refetches, which replace `rows` too).
  const filterKey = JSON.stringify(filters);
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey);
    setPageIndex(0);
  }
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [expanded, setExpanded] = useState<ExpandedState>(true);

  const grouping = useMemo(() => (groupBy === "none" ? [] : [groupBy]), [groupBy]);
  const pageIndex = Math.min(rawPageIndex, Math.max(0, Math.ceil(rows.length / pageSize) - 1));
  const columns = useMemo(() => buildColumns(now, onPatchFilters, scores), [now, onPatchFilters, scores]);
  const table = useTable({
    features: prTableFeatures,
    data: rows,
    columns,
    getRowId: (pr) => pr.id,
    state: {
      sorting,
      columnVisibility: visibility,
      grouping,
      pagination: { pageIndex, pageSize },
      rowSelection,
      expanded,
    },
    onSortingChange: setSorting,
    onColumnVisibilityChange: (u) => setVisibility(resolve(u, visibility)),
    onPaginationChange: (u) => {
      const next = resolve(u, { pageIndex, pageSize });
      setPageIndex(next.pageIndex);
      if (next.pageSize !== pageSize) setPageSize(next.pageSize);
    },
    onRowSelectionChange: setRowSelection,
    onExpandedChange: setExpanded,
    groupedColumnMode: false,
    // Expansion is reset explicitly when grouping changes; auto-reset would collapse groups on every refetch.
    autoResetExpanded: false,
    autoResetPageIndex: false,
  });

  const selected = rows.filter((pr) => rowSelection[pr.id]);
  const visibleColumnCount = table.getVisibleLeafColumns().length;
  const cellPadding = density === "compact" ? "py-1" : "py-2.5";
  const hasFilters = activeFilterCount(filters) > 0 || filters.q !== "";

  return (
    <section className="flex flex-col gap-2" aria-label="Pull requests">
      <TableToolbar
        table={table}
        title={title ?? VIEWS[filters.view].label}
        total={rows.length}
        groupBy={groupBy}
        onGroupBy={(g) => {
          setGroupBy(g);
          setExpanded(true);
          setPageIndex(0);
        }}
        density={density}
        onDensity={setDensity}
      />
      <SelectionBar selected={selected} onClear={() => setRowSelection({})} bulk={bulk} />
      <div className="rounded-md border">
        <Table className="text-sm">
          <TableHeader>
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id}>
                {hg.headers.map((header) => {
                  const sorted = header.column.getIsSorted();
                  return (
                    <TableHead
                      key={header.id}
                      className={cn("h-8 text-xs whitespace-nowrap", header.column.id === "actions" && STICKY_ACTIONS)}
                      aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                    >
                      {header.isPlaceholder ? null : header.column.getCanSort() ? (
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 rounded outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                          onClick={header.column.getToggleSortingHandler()}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {sorted === "asc" ? <ArrowUp className="size-3" aria-hidden /> : sorted === "desc" ? <ArrowDown className="size-3" aria-hidden /> : <ArrowUpDown className="size-3 opacity-40" aria-hidden />}
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={visibleColumnCount}>
                  <EmptyState
                    icon={GitPullRequest}
                    title={hasFilters ? "No pull requests match these filters" : "Nothing here right now"}
                    description={hasFilters ? "Try removing a filter or changing the search." : VIEWS[filters.view].description + " — no pull requests currently match."}
                    action={hasFilters ? <Button size="sm" variant="outline" onClick={onClearFilters}>Clear filters</Button> : undefined}
                  />
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => {
                if (row.getIsGrouped()) {
                  const columnId = row.groupingColumnId!;
                  const value = row.groupingValue;
                  const label = GROUP_VALUE_LABEL[columnId]?.(value) ?? String(value);
                  return (
                    <TableRow key={row.id} className="bg-muted/50 hover:bg-muted/50">
                      <TableCell colSpan={visibleColumnCount} className="py-1">
                        <button
                          type="button"
                          onClick={row.getToggleExpandedHandler()}
                          aria-expanded={row.getIsExpanded()}
                          className="inline-flex items-center gap-1.5 rounded text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {row.getIsExpanded() ? <ChevronDown className="size-3.5" aria-hidden /> : <ChevronRight className="size-3.5" aria-hidden />}
                          {label}
                          <span className="font-normal text-muted-foreground tabular-nums">{row.subRows.length}</span>
                        </button>
                      </TableCell>
                    </TableRow>
                  );
                }
                return (
                  <TableRow key={row.id} data-state={row.getIsSelected() ? "selected" : undefined}>
                    {row.getVisibleCells().map((cell) => (
                      <TableCell key={cell.id} className={cn(cellPadding, "align-middle", cell.column.id === "actions" && STICKY_ACTIONS)}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </TableCell>
                    ))}
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>
      <TablePagination table={table} onPageSize={(n) => { setPageSize(n); setPageIndex(0); }} />
    </section>
  );
}
