"use client";

import { useMemo } from "react";
import { DashboardSkeleton } from "@/components/dashboard/dashboard-skeleton";
import { SummaryCards } from "@/components/dashboard/summary-cards";
import { DetailPanel } from "@/components/pr-detail/detail-panel";
import { FilterBar } from "@/components/filters/filter-bar";
import type { PrScores } from "@/components/pr-table/columns";
import { PrTable } from "@/components/pr-table/pr-table";
import { ErrorState } from "@/components/shared/error-state";
import { Button } from "@/components/ui/button";
import { SavedViewControls } from "@/components/views/saved-view-controls";
import { useFilters } from "@/hooks/use-filters";
import { usePulls } from "@/hooks/use-pulls";
import { applyFilters } from "@/lib/filters/apply";
import { getFacets } from "@/lib/filters/facets";
import { countViews, SUMMARY_CARD_IDS, type FilterContext } from "@/lib/filters/views";
import { categorise, priorityScore } from "@/lib/scoring/score";
import { DEFAULT_FILTERS } from "@/lib/validation/filters";

export function Dashboard() {
  const { data, isPending, isError, error, refetch } = usePulls();
  const { filters, setFilters, patchFilters, savedViewId } = useFilters();

  const ctx = useMemo<FilterContext | null>(
    () => (data ? { viewer: data.viewer.login, now: new Date(data.fetchedAt), staleDays: data.scoring.staleDays } : null),
    [data],
  );
  const counts = useMemo(() => (data && ctx ? countViews(data.pullRequests, SUMMARY_CARD_IDS, ctx) : null), [data, ctx]);
  const rows = useMemo(() => (data && ctx ? applyFilters(data.pullRequests, filters, ctx) : []), [data, ctx, filters]);
  const facets = useMemo(() => getFacets(data?.pullRequests ?? []), [data]);
  const scores = useMemo<PrScores>(() => {
    const map: PrScores = new Map();
    if (!data || !ctx) return map;
    const importance = new Map(data.repositories.map((r) => [r.fullName, r.importance]));
    for (const pr of data.pullRequests) {
      const s = priorityScore(pr, ctx.viewer, ctx.now, importance.get(pr.repoFullName) ?? 1, data.scoring);
      map.set(pr.id, { ...s, category: categorise(pr, ctx.viewer, ctx.now, data.scoring.staleDays) });
    }
    return map;
  }, [data, ctx]);
  const bulk = useMemo(
    () => ({ labels: facets.labels, people: [...new Set([...facets.authors, ...facets.reviewers])].filter((p) => !p.endsWith("[bot]")).sort(), simulated: data?.mode === "demo" }),
    [facets, data?.mode],
  );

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
  const activeView = data.savedViews.find((v) => v.id === savedViewId) ?? null;

  return (
    // Right padding = the open detail panel's width (set by DetailPanel), so no row is hidden under it.
    <div className="flex flex-col gap-4 p-4 md:pr-[calc(var(--pr-panel-width,0px)+1rem)]">
      {isError ? (
        <div role="alert" className="flex items-center gap-3 rounded-md border border-failure/40 bg-failure/10 px-3 py-2 text-sm">
          <span>The last refresh failed ({error.message}). Showing data from {new Date(data.fetchedAt).toISOString().slice(11, 16)} UTC.</span>
          <Button size="sm" variant="outline" className="ml-auto h-7" onClick={() => void refetch()}>Retry</Button>
        </div>
      ) : null}
      <SummaryCards counts={counts} active={filters.view} onSelect={(view) => setFilters({ ...DEFAULT_FILTERS, view }, { savedView: null })} />
      <div className="flex flex-wrap items-start gap-1.5">
        <FilterBar filters={filters} facets={facets} onChange={setFilters} />
        <SavedViewControls filters={filters} active={activeView} savedViews={data.savedViews} onSaved={(v) => setFilters(v.filters, { savedView: v.id })} />
      </div>
      <PrTable
        rows={rows}
        now={ctx.now}
        filters={filters}
        onPatchFilters={patchFilters}
        onClearFilters={() => setFilters({ ...DEFAULT_FILTERS, view: filters.view })}
        scores={scores}
        bulk={bulk}
        title={activeView?.name}
      />
      <DetailPanel />
    </div>
  );
}
