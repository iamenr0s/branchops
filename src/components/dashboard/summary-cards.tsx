"use client";

import { cn } from "cn";
import { SUMMARY_CARD_LABELS, VIEWS } from "@/lib/filters/views";
import type { Tone } from "@/lib/pr/display";
import type { ViewId } from "@/lib/validation/filters";

const CARD_TONE: Partial<Record<ViewId, Tone>> = {
  ready: "success",
  approved: "success",
  "merged-this-week": "success",
  "failed-checks": "failure",
  conflicts: "failure",
  "awaiting-review": "pending",
  "needs-my-review": "pending",
  stale: "pending",
  drafts: "draft",
};
const TONE_TEXT: Record<Tone, string> = {
  success: "text-success",
  failure: "text-failure",
  pending: "text-pending",
  draft: "text-draft",
  neutral: "text-muted-foreground",
};
const TONE_DOT: Record<Tone, string> = {
  success: "border-success bg-success",
  failure: "border-failure bg-failure",
  pending: "border-pending bg-pending",
  draft: "border-draft bg-draft",
  neutral: "border-muted-foreground bg-muted-foreground",
};

// A PR's life, left to right; the rail between stops is the point of the design.
const LIFECYCLE: ViewId[] = ["drafts", "awaiting-review", "approved", "ready", "merged-this-week"];
const BLOCKERS: ViewId[] = ["failed-checks", "conflicts", "stale"];
const FOR_YOU: ViewId[] = ["needs-my-review"];

type SelectProps = { counts: Record<ViewId, number>; active: ViewId; onSelect: (id: ViewId) => void };

const label = (id: ViewId) => SUMMARY_CARD_LABELS[id] ?? VIEWS[id].label;
const stopButton = "rounded-md text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring";

function Stop({ id, counts, active, onSelect, rail, emphasise }: SelectProps & { id: ViewId; rail: boolean; emphasise: boolean }) {
  const tone = CARD_TONE[id] ?? "neutral";
  const count = counts[id];
  const isActive = active === id;
  return (
    <button
      type="button"
      onClick={() => onSelect(id)}
      aria-pressed={isActive}
      title={VIEWS[id].description}
      className={cn(stopButton, "flex min-w-0 flex-1 flex-col gap-1 px-1.5 pt-1.5 pb-1", isActive && "bg-accent")}
    >
      <span className="flex w-full items-center" aria-hidden>
        <span
          className={cn(
            "size-2.5 shrink-0 rounded-full border-2",
            count === 0 ? "border-border" : TONE_DOT[tone],
            isActive && "ring-2 ring-branch ring-offset-2 ring-offset-card",
          )}
        />
        {rail ? <span className="-mr-1.5 ml-1 h-px flex-1 bg-border" /> : null}
      </span>
      <span className={cn("text-xl leading-none font-semibold tabular-nums", emphasise && count > 0 && TONE_TEXT[tone])}>{count}</span>
      <span className={cn("text-xs leading-tight text-muted-foreground", isActive && "font-medium text-foreground")}>{label(id)}</span>
    </button>
  );
}

function Section({ caption, ids, rail = false, emphasise = false, className, ...select }: SelectProps & { caption: string; ids: ViewId[]; rail?: boolean; emphasise?: boolean; className?: string }) {
  return (
    <div role="group" aria-label={caption} className={cn("flex min-w-0 flex-col gap-0.5", className)}>
      <span className="px-1.5 text-xs font-medium">{caption}</span>
      <div className="flex">
        {ids.map((id, i) => (
          <Stop key={id} id={id} rail={rail && i < ids.length - 1} emphasise={emphasise} {...select} />
        ))}
      </div>
    </div>
  );
}

/** The §2 summary as one "merge line": lifecycle stops on a rail, then blockers, then what waits on you. Each stop filters the table. */
export function SummaryCards(select: SelectProps) {
  const isAll = select.active === "all";
  return (
    <div role="group" aria-label="Summary" className="flex flex-col gap-2 rounded-lg border bg-card p-2 lg:flex-row lg:items-stretch lg:gap-3">
      <button
        type="button"
        onClick={() => select.onSelect("all")}
        aria-pressed={isAll}
        title={VIEWS.all.description}
        className={cn(stopButton, "flex shrink-0 items-baseline gap-2 px-2 py-1 lg:flex-col lg:items-start lg:justify-end lg:gap-1", isAll && "bg-accent")}
      >
        <span className="text-3xl leading-none font-bold tabular-nums">{select.counts.all}</span>
        <span className={cn("text-xs text-muted-foreground", isAll && "font-medium text-foreground")}>{label("all")}</span>
      </button>
      <Section caption="On the way to merge" ids={LIFECYCLE} rail className="border-t pt-2 lg:flex-[5] lg:border-t-0 lg:border-l lg:pt-0 lg:pl-3" {...select} />
      {/* Side by side on small screens to keep the band short; on desktop the wrapper dissolves into the main row. */}
      <div className="flex gap-3 border-t pt-2 lg:contents">
        <Section caption="Blocked by" ids={BLOCKERS} emphasise className="flex-[3] lg:border-l lg:pl-3" {...select} />
        <Section caption="Waiting on you" ids={FOR_YOU} emphasise className="flex-[1.1] border-l pl-3" {...select} />
      </div>
    </div>
  );
}
