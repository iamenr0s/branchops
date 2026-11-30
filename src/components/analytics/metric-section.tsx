import { METRIC_DEFINITIONS, type MetricId } from "@/lib/analytics/definitions";

/** A titled analytics block that always shows how its metric is calculated. */
export function MetricSection({ id, title: titleOverride, value, children }: { id: MetricId; title?: string; value?: React.ReactNode; children?: React.ReactNode }) {
  const { title: defaultTitle, definition } = METRIC_DEFINITIONS[id];
  const title = titleOverride ?? defaultTitle;
  const headingId = `metric-${id}${titleOverride ? "-detail" : ""}`;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2 rounded-md border bg-card px-3 py-2">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id={headingId} className="text-xs font-medium text-muted-foreground">
          {title}
        </h2>
      </div>
      {value !== undefined ? <div className="text-xl font-semibold tabular-nums">{value}</div> : null}
      {children}
      <p className="text-[0.7rem] leading-snug text-muted-foreground">{definition}</p>
    </section>
  );
}
