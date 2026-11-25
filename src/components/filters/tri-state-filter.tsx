"use client";

import { cn } from "cn";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TRI_STATE } from "@/lib/validation/filters";

type Tri = (typeof TRI_STATE)[number];

export function TriStateFilter({ label, value, onChange, onlyLabel, excludeLabel }: { label: string; value: Tri; onChange: (v: Tri) => void; onlyLabel: string; excludeLabel: string }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as Tri)}>
      <SelectTrigger size="sm" aria-label={label} className={cn("h-7! gap-1 px-2 text-xs", value !== "any" && "border-foreground/40")}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="any">{label}: any</SelectItem>
        <SelectItem value="only">{onlyLabel}</SelectItem>
        <SelectItem value="exclude">{excludeLabel}</SelectItem>
      </SelectContent>
    </Select>
  );
}
