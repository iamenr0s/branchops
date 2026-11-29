// How each metric is calculated (§9). Shown in the UI next to each metric; docs/ANALYTICS.md mirrors this text.
export type MetricId =
  | "timeToMerge"
  | "timeToFirstReview"
  | "throughput"
  | "reviewTurnaround"
  | "openTrend"
  | "staleTrend"
  | "activityByRepo"
  | "ciFailure"
  | "ageDistribution";

export const METRIC_DEFINITIONS: Record<MetricId, { title: string; definition: string }> = {
  timeToMerge: {
    title: "Average time to merge",
    definition: "Mean of (merged at − created at) over PRs merged inside the date range. Median shown alongside.",
  },
  timeToFirstReview: {
    title: "Average time to first review",
    definition: "Mean of (first review submitted − created at) over PRs whose first review was submitted inside the date range.",
  },
  throughput: {
    title: "PR throughput",
    definition: "Number of PRs merged inside the date range, and that count divided by the range length in weeks.",
  },
  reviewTurnaround: {
    title: "Review turnaround",
    definition: "Median and 90th percentile (nearest rank) of the same first-review delays, so a few slow reviews do not hide the typical wait.",
  },
  openTrend: {
    title: "Open PR trend",
    definition: "At the end of each day (or week, for ranges over 31 days): PRs created on or before that moment and not yet merged or closed.",
  },
  staleTrend: {
    title: "Stale PR trend",
    definition:
      "At the end of each bucket: open PRs whose latest known activity (created, first review or last update, whichever is latest and not after that moment) is at least the stale threshold old. Activity GitHub does not report individually can make past values higher than they were.",
  },
  activityByRepo: {
    title: "PR activity by repository",
    definition: "Per repository: PRs opened, merged and closed without merging inside the date range, plus PRs open now.",
  },
  ciFailure: {
    title: "CI failure rate",
    definition: "Share of PRs active during the range (open at any point in it) whose latest checks failed, out of those whose latest checks concluded. Pending and no-check PRs are excluded.",
  },
  ageDistribution: {
    title: "PR age distribution",
    definition: "Currently open PRs grouped by time since creation. Not affected by the date range.",
  },
};

/** Coverage note: what history the metrics are computed from in each mode. */
export const HISTORY_NOTE = {
  demo: "Demo data: generated PRs covering the last 90 days.",
  github: "Live data: open PRs plus the 30 most recently updated merged or closed PRs per included repository. Long ranges on busy repositories only see that recent history.",
} as const;
