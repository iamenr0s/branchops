"use client";

import { useMemo } from "react";
import { DashboardSkeleton } from "@/components/dashboard/dashboard-skeleton";
import { SummaryCards } from "@/components/dashboard/summary-cards";
import { DetailPanel } from "@/components/pr-detail/detail-panel";
import { FilterBar } from "@/components/filters/filter-bar";
import { PrTable } from "@/components/pr-table/pr-table";
import { ErrorState } from "@/components/shared/error-state";
import { Button } from "@/components/ui/button";
import { useFilters } from "@/hooks/use-filters";
import { usePulls } from "@/hooks/use-pulls";
import { applyFilters } from "@/lib/filters/apply";
import { getFacets } from "@/lib/filters/facets";
import { countViews, SUMMARY_CARD_IDS, type FilterContext } from "@/lib/filters/views";
import { DEFAULT_STALE_DAYS } from "@/lib/pr/status";
import { DEFAULT_FILTERS } from "@/lib/validation/filters";

export function Dashboard() {
  const { data, isPending, isError, error, refetch } = usePulls();
  const { filters, setFilters, patchFilters } = useFilters();

  const ctx = useMemo<FilterContext | null>(
    () => (data ? { viewer: data.viewer.login, now: new Date(data.fetchedAt), staleDays: DEFAULT_STALE_DAYS } : null),
    [data],
  );
  const counts = useMemo(() => (data && ctx ? countViews(data.pullRequests, SUMMARY_CARD_IDS, ctx) : null), [data, ctx]);
  const rows = useMemo(() => (data && ctx ? applyFilters(data.pullRequests, filters, ctx) : []), [data, ctx, filters]);
  const facets = useMemo(() => getFacets(data?.pullRequests ?? []), [data]);

  if (isPending) return <DashboardSkeleton />;
  if (!data || !ctx || !counts) {
    return (
      <ErrorState
        title="Pull requests could not be loaded"
        message={isError ? error.message : "No data available."}
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    // Right padding = the open detail panel's width (set by DetailPanel), so no row is hidden under it.
    <div className="flex flex-col gap-4 p-4 md:pr-[calc(var(--pr-panel-width,0px)+1rem)]">
      {isError ? (
        <div role="alert" className="flex items-center gap-3 rounded-md border border-failure/40 bg-failure/10 px-3 py-2 text-sm">
          <span>The last refresh failed ({error.message}). Showing data from {new Date(data.fetchedAt).toISOString().slice(11, 16)} UTC.</span>
          <Button size="sm" variant="outline" className="ml-auto h-7" onClick={() => void refetch()}>Retry</Button>
        </div>
      ) : null}
      <SummaryCards counts={counts} active={filters.view} onSelect={(view) => setFilters({ ...DEFAULT_FILTERS, view })} />
      <FilterBar filters={filters} facets={facets} onChange={setFilters} />
      <PrTable rows={rows} now={ctx.now} filters={filters} onPatchFilters={patchFilters} onClearFilters={() => setFilters({ ...DEFAULT_FILTERS, view: filters.view })} />
      <DetailPanel />
    </div>
  );
}
