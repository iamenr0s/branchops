"use client";

import { endOfDay, format, startOfDay, subDays } from "date-fns";
import { BarChart3 } from "lucide-react";
import { useMemo, useState } from "react";
import { BarChart } from "@/components/analytics/bar-chart";
import { DateRangeControls, type RangeState } from "@/components/analytics/date-range-controls";
import { MetricSection } from "@/components/analytics/metric-section";
import { MultiSelectFilter } from "@/components/filters/multi-select-filter";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePulls } from "@/hooks/use-pulls";
import { HISTORY_NOTE } from "@/lib/analytics/definitions";
import { computeAnalytics, type DurationStat, type SeriesPoint } from "@/lib/analytics/metrics";

function hours(h: number | null): string {
  if (h === null) return "—";
  if (h < 1) return `${Math.round(h * 60)} min`;
  if (h < 48) return `${h.toFixed(1)} h`;
  return `${(h / 24).toFixed(1)} d`;
}

const percent = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);
const sampleNote = (s: DurationStat) => `${s.count} PR${s.count === 1 ? "" : "s"}`;
const DEFAULT_RANGE: RangeState = { kind: "preset", days: 30 };
const toBars = (series: SeriesPoint[]) => series.map((p) => ({ key: p.start, label: format(new Date(p.start), "d MMM"), value: p.value }));

function AnalyticsSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-4" role="status" aria-busy="true">
      <span className="sr-only">Loading analytics…</span>
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-36" />
      ))}
    </div>
  );
}

export function AnalyticsDashboard() {
  const { data, isPending, isError, error, refetch } = usePulls();
  const [range, setRange] = useState<RangeState>(DEFAULT_RANGE);
  const [repos, setRepos] = useState<string[]>([]);

  const now = useMemo(() => (data ? new Date(data.fetchedAt) : null), [data]);
  const period = useMemo(() => {
    if (!now) return null;
    if (range.kind === "preset") return { from: startOfDay(subDays(now, range.days - 1)), to: now };
    const from = startOfDay(new Date(`${range.from}T00:00:00`));
    const to = new Date(Math.min(endOfDay(new Date(`${range.to}T00:00:00`)).getTime(), now.getTime()));
    return from < to ? { from, to } : null;
  }, [now, range]);
  const report = useMemo(
    () => (data && now && period ? computeAnalytics(data.pullRequests, { ...period, now, staleDays: data.scoring.staleDays, repos }) : null),
    [data, now, period, repos],
  );
  const repoOptions = useMemo(() => (data?.repositories ?? []).filter((r) => r.included).map((r) => ({ value: r.fullName, label: r.fullName })), [data]);

  if (isPending) return <AnalyticsSkeleton />;
  // A failed background refresh keeps the last data and shows a banner (same as the dashboard).
  if (!data || !now) {
    return <ErrorState title="Analytics could not be loaded" message={isError ? error.message : "No data available."} onRetry={() => void refetch()} />;
  }

  const bucketWord = report?.bucket === "week" ? "week" : "day";
  return (
    <div className="flex flex-col gap-3">
      {isError ? (
        <div role="alert" className="flex items-center gap-3 rounded-md border border-failure/40 bg-failure/10 px-3 py-2 text-sm">
          <span>The last refresh failed ({error.message}). Showing data from {format(now, "HH:mm")}.</span>
          <Button size="sm" variant="outline" className="ml-auto h-7" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <DateRangeControls value={range} onChange={setRange} current={{ from: format(period?.from ?? now, "yyyy-MM-dd"), to: format(now, "yyyy-MM-dd") }} />
        <MultiSelectFilter label="Repository" options={repoOptions} selected={repos} onChange={setRepos} />
        <p className="ml-auto text-xs text-muted-foreground">{HISTORY_NOTE[data.mode]}</p>
      </div>

      {!period ? (
        <p role="alert" className="text-sm text-failure">
          The start date must be on or before the end date.
        </p>
      ) : !report || report.activityByRepo.length === 0 ? (
        data.pullRequests.length === 0 ? (
          <EmptyState icon={BarChart3} title="No pull requests yet" description="Analytics appear once included repositories have pull requests." />
        ) : (
          <EmptyState
            icon={BarChart3}
            title="No pull requests match"
            description="Nothing was opened, merged or closed in this range, and no matching pull request is open."
            action={
              <Button size="sm" variant="outline" onClick={() => (setRepos([]), setRange(DEFAULT_RANGE))}>
                Reset filters
              </Button>
            }
          />
        )
      ) : (
        <>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {format(period.from, "d MMM yyyy")} – {format(period.to, "d MMM yyyy")} · {repos.length === 0 ? "all repositories" : repos.length === 1 ? repos[0] : `${repos.length} repositories`}
          </p>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-4">
            <MetricSection id="timeToMerge" value={hours(report.timeToMerge.meanHours)}>
              <p className="text-xs text-muted-foreground">
                Median {hours(report.timeToMerge.medianHours)} · {sampleNote(report.timeToMerge)}
              </p>
            </MetricSection>
            <MetricSection id="timeToFirstReview" value={hours(report.timeToFirstReview.meanHours)}>
              <p className="text-xs text-muted-foreground">{sampleNote(report.timeToFirstReview)}</p>
            </MetricSection>
            <MetricSection id="reviewTurnaround" value={hours(report.timeToFirstReview.medianHours)}>
              <p className="text-xs text-muted-foreground">p90 {hours(report.timeToFirstReview.p90Hours)}</p>
            </MetricSection>
            <MetricSection id="ciFailure" value={<span className={report.ciFailure.overall.rate ? "text-failure" : undefined}>{percent(report.ciFailure.overall.rate)}</span>}>
              <p className="text-xs text-muted-foreground">
                {report.ciFailure.overall.failing} of {report.ciFailure.overall.concluded} PRs failing
              </p>
            </MetricSection>
          </div>

          <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            <MetricSection id="throughput" value={`${report.throughput.total} merged`}>
              <p className="text-xs text-muted-foreground">{report.throughput.perWeek.toFixed(1)} per week</p>
              <BarChart label={`PRs merged per ${bucketWord}`} bars={toBars(report.throughput.series)} barClassName="bg-success/70" />
            </MetricSection>
            <MetricSection id="openTrend" value={report.openTrend.at(-1)?.value ?? 0}>
              <BarChart label={`Open PRs at the end of each ${bucketWord}`} bars={toBars(report.openTrend)} />
            </MetricSection>
            <MetricSection id="staleTrend" value={report.staleTrend.at(-1)?.value ?? 0}>
              <p className="text-xs text-muted-foreground">Stale after {data.scoring.staleDays} days without activity</p>
              <BarChart label={`Stale PRs at the end of each ${bucketWord}`} bars={toBars(report.staleTrend)} barClassName="bg-pending/70" />
            </MetricSection>
            <MetricSection id="ageDistribution">
              <BarChart label="Open PRs by age" bars={report.ageDistribution.map((b) => ({ key: b.label, label: b.label, value: b.count }))} />
            </MetricSection>
          </div>

          <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            <MetricSection id="activityByRepo">
              {report.activityByRepo.length === 0 ? (
                <p className="text-sm text-muted-foreground">No activity in this range.</p>
              ) : (
                <Table className="text-xs">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Repository</TableHead>
                      <TableHead className="text-right">Opened</TableHead>
                      <TableHead className="text-right">Merged</TableHead>
                      <TableHead className="text-right">Closed</TableHead>
                      <TableHead className="text-right">Open now</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report.activityByRepo.map((r) => (
                      <TableRow key={r.repo}>
                        <TableCell className="font-medium">{r.repo}</TableCell>
                        <TableCell className="text-right tabular-nums">{r.opened}</TableCell>
                        <TableCell className="text-right tabular-nums">{r.merged}</TableCell>
                        <TableCell className="text-right tabular-nums">{r.closed}</TableCell>
                        <TableCell className="text-right tabular-nums">{r.open}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </MetricSection>
            <MetricSection id="ciFailure" title="CI failure rate by repository">
              {report.ciFailure.byRepo.length === 0 ? (
                <p className="text-sm text-muted-foreground">No concluded checks in this range.</p>
              ) : (
                <Table className="text-xs">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Repository</TableHead>
                      <TableHead className="text-right">Failing</TableHead>
                      <TableHead className="text-right">Concluded</TableHead>
                      <TableHead className="text-right">Failure rate</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report.ciFailure.byRepo.map((r) => (
                      <TableRow key={r.repo}>
                        <TableCell className="font-medium">{r.repo}</TableCell>
                        <TableCell className="text-right tabular-nums">{r.failing}</TableCell>
                        <TableCell className="text-right tabular-nums">{r.concluded}</TableCell>
                        <TableCell className={`text-right tabular-nums ${r.failing ? "text-failure" : "text-success"}`}>{percent(r.rate)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </MetricSection>
          </div>
        </>
      )}
    </div>
  );
}
