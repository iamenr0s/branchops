"use client";

import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { PrTable } from "@/components/pr-table/table-features";

export const PAGE_SIZES = [25, 50, 100] as const;

export function TablePagination({ table, onPageSize }: { table: PrTable; onPageSize: (n: number) => void }) {
  const { pageIndex, pageSize } = table.state.pagination;
  const pageCount = Math.max(1, table.getPageCount());
  return (
    <nav className="flex flex-wrap items-center justify-end gap-3 text-xs" aria-label="Pagination">
      <div className="flex items-center gap-1.5">
        <span className="text-muted-foreground">Rows per page</span>
        <Select value={String(pageSize)} onValueChange={(v) => onPageSize(Number(v))}>
          <SelectTrigger size="sm" className="h-7! w-16 text-xs" aria-label="Rows per page">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PAGE_SIZES.map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <span className="tabular-nums" aria-live="polite">Page {pageIndex + 1} of {pageCount}</span>
      <div className="flex gap-1">
        <Button variant="outline" size="icon" className="size-7" onClick={() => table.firstPage()} disabled={!table.getCanPreviousPage()} aria-label="First page"><ChevronsLeft className="size-3.5" aria-hidden /></Button>
        <Button variant="outline" size="icon" className="size-7" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()} aria-label="Previous page"><ChevronLeft className="size-3.5" aria-hidden /></Button>
        <Button variant="outline" size="icon" className="size-7" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()} aria-label="Next page"><ChevronRight className="size-3.5" aria-hidden /></Button>
        <Button variant="outline" size="icon" className="size-7" onClick={() => table.lastPage()} disabled={!table.getCanNextPage()} aria-label="Last page"><ChevronsRight className="size-3.5" aria-hidden /></Button>
      </div>
    </nav>
  );
}
