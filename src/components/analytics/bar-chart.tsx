import { cn } from "cn";

export interface Bar {
  key: string;
  label: string;
  value: number;
}

/** Dense CSS bar chart; values are exposed as a list for screen readers and as hover titles. */
export function BarChart({ bars, label, barClassName = "bg-primary/70", format = String }: { bars: Bar[]; label: string; barClassName?: string; format?: (v: number) => string }) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  const tickEvery = Math.ceil(bars.length / 8);
  return (
    <div className="flex flex-col gap-1">
      <p aria-hidden className="text-[0.65rem] text-muted-foreground tabular-nums">Max {format(max)}</p>
      {/* role="list": Safari drops list semantics from unstyled lists. */}
      <ul role="list" aria-label={label} className="flex h-28 items-end gap-px">
        {bars.map((b) => (
          <li key={b.key} className="group flex h-full flex-1 items-end" title={`${b.label}: ${format(b.value)}`}>
            <span className="sr-only">
              {b.label}: {format(b.value)}
            </span>
            <span
              aria-hidden
              className={cn("w-full rounded-sm transition-opacity group-hover:opacity-80", barClassName)}
              style={{ height: `${(b.value / max) * 100}%`, minHeight: b.value > 0 ? 2 : 0 }}
            />
          </li>
        ))}
      </ul>
      <div aria-hidden className="flex gap-px text-[0.65rem] text-muted-foreground">
        {bars.map((b, i) => (
          <span key={b.key} className="flex-1 overflow-visible whitespace-nowrap">
            {i % tickEvery === 0 ? b.label : ""}
          </span>
        ))}
      </div>
    </div>
  );
}
