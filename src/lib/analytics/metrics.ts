// Analytics metrics (§9). Pure, framework-free; every formula is documented in definitions.ts and docs/ANALYTICS.md.
import type { PullRequest } from "@/types/pr";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export interface AnalyticsOptions {
  from: Date;
  to: Date;
  /** Reference time for "currently open" snapshots (age distribution, open counts). */
  now: Date;
  staleDays: number;
  /** Repository full names to include; empty or omitted means all. */
  repos?: string[];
}

export interface DurationStat {
  count: number;
  meanHours: number | null;
  medianHours: number | null;
  p90Hours: number | null;
}

export interface SeriesPoint {
  /** ISO start of the bucket. */
  start: string;
  value: number;
}

export interface RepoActivity {
  repo: string;
  opened: number;
  merged: number;
  closed: number;
  open: number;
}

export interface CiFailure {
  repo: string;
  /** PRs whose latest checks concluded (success or failure). */
  concluded: number;
  failing: number;
  rate: number | null;
}

export interface AgeBucket {
  label: string;
  count: number;
}

export interface AnalyticsReport {
  bucket: "day" | "week";
  timeToMerge: DurationStat;
  timeToFirstReview: DurationStat;
  throughput: { total: number; perWeek: number; series: SeriesPoint[] };
  openTrend: SeriesPoint[];
  staleTrend: SeriesPoint[];
  activityByRepo: RepoActivity[];
  ciFailure: { overall: CiFailure; byRepo: CiFailure[] };
  ageDistribution: AgeBucket[];
}

export const AGE_BUCKETS: Array<{ label: string; maxDays: number }> = [
  { label: "< 1 day", maxDays: 1 },
  { label: "1–3 days", maxDays: 3 },
  { label: "3–7 days", maxDays: 7 },
  { label: "1–2 weeks", maxDays: 14 },
  { label: "2–4 weeks", maxDays: 30 },
  { label: "30+ days", maxDays: Infinity },
];

const ms = (iso: string | null) => (iso === null ? null : Date.parse(iso));

/** Mean, median and nearest-rank p90 of durations in hours. */
export function durationStat(hours: number[]): DurationStat {
  if (hours.length === 0) return { count: 0, meanHours: null, medianHours: null, p90Hours: null };
  const s = [...hours].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return {
    count: s.length,
    meanHours: s.reduce((a, b) => a + b, 0) / s.length,
    medianHours: s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2,
    p90Hours: s[Math.ceil(0.9 * s.length) - 1]!,
  };
}

/** Bucket boundaries: daily up to 31 days, weekly beyond; buckets start at `from`, the last one is cut at `to`. */
export function buckets(from: Date, to: Date): { size: "day" | "week"; starts: number[] } {
  const span = to.getTime() - from.getTime();
  const size = span <= 31 * DAY ? "day" : "week";
  const step = size === "day" ? DAY : 7 * DAY;
  const starts: number[] = [];
  for (let t = from.getTime(); t < to.getTime(); t += step) starts.push(t);
  return { size, starts };
}

function isOpenAt(pr: PullRequest, t: number): boolean {
  const closed = ms(pr.closedAt) ?? ms(pr.mergedAt);
  return Date.parse(pr.createdAt) <= t && (closed === null || closed > t);
}

/** Latest activity timestamp we know of at or before `t` (callers ensure createdAt <= t). */
function lastKnownActivity(pr: PullRequest, t: number): number {
  return Math.max(...[pr.createdAt, pr.firstReviewAt, pr.updatedAt].map(ms).filter((v): v is number => v !== null && v <= t));
}

const inRange = (v: number | null, from: number, to: number): v is number => v !== null && v >= from && v <= to;

export function computeAnalytics(all: PullRequest[], opts: AnalyticsOptions): AnalyticsReport {
  const from = opts.from.getTime();
  const to = opts.to.getTime();
  const now = opts.now.getTime();
  const repoSet = opts.repos?.length ? new Set(opts.repos) : null;
  const prs = repoSet ? all.filter((p) => repoSet.has(p.repoFullName)) : all;
  const { size, starts } = buckets(opts.from, opts.to);
  const step = size === "day" ? DAY : 7 * DAY;
  // Snapshots are taken at each bucket's end (capped at `to`).
  const ends = starts.map((s) => Math.min(s + step, to));
  const point = (i: number, value: number): SeriesPoint => ({ start: new Date(starts[i]!).toISOString(), value });

  const merged = prs.filter((p) => inRange(ms(p.mergedAt), from, to));
  const timeToMerge = durationStat(merged.map((p) => (ms(p.mergedAt)! - Date.parse(p.createdAt)) / HOUR));
  const timeToFirstReview = durationStat(
    prs.filter((p) => inRange(ms(p.firstReviewAt), from, to)).map((p) => (ms(p.firstReviewAt)! - Date.parse(p.createdAt)) / HOUR),
  );

  const last = starts.length - 1;
  const throughputSeries = starts.map((s, i) =>
    point(i, merged.filter((p) => ms(p.mergedAt)! >= s && (i === last ? ms(p.mergedAt)! <= to : ms(p.mergedAt)! < ends[i]!)).length),
  );
  const rangeWeeks = Math.max((to - from) / (7 * DAY), 1 / 7);

  const openTrend = ends.map((t, i) => point(i, prs.filter((p) => isOpenAt(p, t)).length));
  const staleTrend = ends.map((t, i) => point(i, prs.filter((p) => isOpenAt(p, t) && t - lastKnownActivity(p, t) >= opts.staleDays * DAY).length));

  const byRepo = new Map<string, RepoActivity>();
  const entry = (repo: string) => {
    let e = byRepo.get(repo);
    if (!e) byRepo.set(repo, (e = { repo, opened: 0, merged: 0, closed: 0, open: 0 }));
    return e;
  };
  for (const p of prs) {
    if (inRange(Date.parse(p.createdAt), from, to)) entry(p.repoFullName).opened++;
    if (inRange(ms(p.mergedAt), from, to)) entry(p.repoFullName).merged++;
    if (p.state === "CLOSED" && inRange(ms(p.closedAt), from, to)) entry(p.repoFullName).closed++;
    if (p.state === "OPEN") entry(p.repoFullName).open++;
  }
  const total = (a: RepoActivity) => a.opened + a.merged + a.closed;
  const activityByRepo = [...byRepo.values()].sort((a, b) => total(b) - total(a) || a.repo.localeCompare(b.repo));

  // CI population: PRs active during the range whose latest checks concluded.
  const ciPrs = prs.filter((p) => {
    const closed = ms(p.closedAt) ?? ms(p.mergedAt);
    return (p.ciStatus === "SUCCESS" || p.ciStatus === "FAILURE") && Date.parse(p.createdAt) <= to && (closed === null || closed >= from);
  });
  const ciOf = (repo: string, list: PullRequest[]): CiFailure => {
    const failing = list.filter((p) => p.ciStatus === "FAILURE").length;
    return { repo, concluded: list.length, failing, rate: list.length ? failing / list.length : null };
  };
  const ciRepos = [...new Set(ciPrs.map((p) => p.repoFullName))].sort();

  const open = prs.filter((p) => p.state === "OPEN");
  const ageDistribution = AGE_BUCKETS.map((b, i) => ({
    label: b.label,
    count: open.filter((p) => {
      const days = (now - Date.parse(p.createdAt)) / DAY;
      return days < b.maxDays && days >= (AGE_BUCKETS[i - 1]?.maxDays ?? -Infinity);
    }).length,
  }));

  return {
    bucket: size,
    timeToMerge,
    timeToFirstReview,
    throughput: { total: merged.length, perWeek: merged.length / rangeWeeks, series: throughputSeries },
    openTrend,
    staleTrend,
    activityByRepo,
    ciFailure: { overall: ciOf("All repositories", ciPrs), byRepo: ciRepos.map((r) => ciOf(r, ciPrs.filter((p) => p.repoFullName === r))) },
    ageDistribution,
  };
}
