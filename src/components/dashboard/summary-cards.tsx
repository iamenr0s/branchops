"use client";

import { cn } from "cn";
import { VIEW_ICONS } from "@/components/layout/view-icons";
import { SUMMARY_CARD_IDS, SUMMARY_CARD_LABELS, VIEWS } from "@/lib/filters/views";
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

export function SummaryCards({ counts, active, onSelect }: { counts: Record<ViewId, number>; active: ViewId; onSelect: (id: ViewId) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5 min-[1760px]:grid-cols-10" role="group" aria-label="Summary">
      {SUMMARY_CARD_IDS.map((id) => {
        const Icon = VIEW_ICONS[id];
        const tone = CARD_TONE[id] ?? "neutral";
        const isActive = active === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onSelect(id)}
            aria-pressed={isActive}
            title={VIEWS[id].description}
            className={cn(
              "flex flex-col gap-1 rounded-md border bg-card px-3 py-2 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
              isActive && "border-foreground/40 bg-accent",
            )}
          >
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Icon className={cn("size-3.5", TONE_TEXT[tone])} aria-hidden />
              <span className="truncate">{SUMMARY_CARD_LABELS[id] ?? VIEWS[id].label}</span>
            </span>
            <span className="text-xl font-semibold tabular-nums">{counts[id]}</span>
          </button>
        );
      })}
    </div>
  );
}
