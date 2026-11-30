"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const RANGE_PRESETS = [7, 30, 90] as const;
export type RangeState = { kind: "preset"; days: (typeof RANGE_PRESETS)[number] } | { kind: "custom"; from: string; to: string };

/**
 * Preset ranges plus a custom from/to (inclusive calendar days, local time). `current` is the active window as
 * yyyy-MM-dd, used to fill the other bound when switching from a preset.
 */
export function DateRangeControls({ value, onChange, current }: { value: RangeState; onChange: (v: RangeState) => void; current: { from: string; to: string } }) {
  const maxDate = current.to;
  const custom = value.kind === "custom" ? value : null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Date range">
      {RANGE_PRESETS.map((days) => (
        <Button
          key={days}
          size="sm"
          variant={value.kind === "preset" && value.days === days ? "secondary" : "ghost"}
          aria-pressed={value.kind === "preset" && value.days === days}
          className="h-7 px-2 text-xs"
          onClick={() => onChange({ kind: "preset", days })}
        >
          Last {days} days
        </Button>
      ))}
      <Input
        type="date"
        aria-label="From date"
        className="h-7 w-36 text-xs"
        max={custom?.to ?? maxDate}
        value={custom?.from ?? ""}
        onChange={(e) => e.target.value && onChange({ kind: "custom", from: e.target.value, to: custom?.to ?? current.to })}
      />
      <span className="text-xs text-muted-foreground" aria-hidden>
        –
      </span>
      <Input
        type="date"
        aria-label="To date"
        className="h-7 w-36 text-xs"
        min={custom?.from ?? current.from}
        max={maxDate}
        value={custom?.to ?? ""}
        onChange={(e) => e.target.value && onChange({ kind: "custom", from: custom?.from ?? current.from, to: e.target.value })}
      />
    </div>
  );
}
