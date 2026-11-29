# Analytics metric definitions

The analytics page (`/analytics`) computes every metric from the same pull request data as the dashboard, in the
browser, with pure functions in `src/lib/analytics/metrics.ts` (tests: `tests/unit/analytics.test.ts`). The text below
mirrors `src/lib/analytics/definitions.ts`, which the UI shows under each metric.

**Inputs.** Date range (last 7, 30 or 90 days, or custom calendar days in local time; the range ends at the time the data
was fetched) and an optional repository filter. Ranges up to 31 days use daily buckets, longer ranges weekly buckets.
Trend values are snapshots at the end of each bucket.

| Metric | Calculation |
|---|---|
| Average time to merge | Mean of (merged at − created at) over PRs merged inside the range. Median shown alongside. |
| Average time to first review | Mean of (first review submitted − created at) over PRs whose first review was submitted inside the range. |
| Review turnaround | Median and 90th percentile (nearest rank) of the same first-review delays. |
| PR throughput | PRs merged inside the range, and that count divided by the range length in weeks. Chart: merges per bucket. |
| Open PR trend | At each bucket end: PRs created on or before that moment and not yet merged or closed. |
| Stale PR trend | At each bucket end: open PRs whose latest known activity (created, first review or last update, whichever is latest and not after that moment) is at least the stale threshold old (Settings → Prioritisation, default 14 days). |
| PR activity by repository | Per repository: opened, merged and closed-without-merge inside the range, plus open now. |
| CI failure rate | PRs active during the range (open at any point in it) whose latest checks failed, divided by those whose latest checks concluded (success or failure). Pending and no-check PRs are excluded. Overall and per repository. |
| PR age distribution | Currently open PRs by time since creation: < 1 day, 1–3 days, 3–7 days, 1–2 weeks, 2–4 weeks, 30+ days. Ignores the date range. |

## Limitations

- **History window (live mode).** The PR list holds open PRs plus the 30 most recently updated merged or closed PRs per
  included repository (`RECENT_CLOSED` in `src/lib/github/queries.ts`). On busy repositories, long ranges only see that
  recent history, so throughput and merge times reflect the latest 30 closures per repository. Demo data covers 90 days.
- **Stale trend.** GitHub's PR list exposes only the latest update time, not every past activity, so for PRs updated
  after a snapshot the earlier activity in between is unknown and past stale counts can be higher than they were. The
  latest point equals the dashboard's "Stale" count exactly.
- **CI failure rate** uses each PR's *latest* check rollup, not every historical run.
- **First review** is the earliest submitted review of any kind (approve, request changes or comment) by anyone.
