"use client";

import { cn } from "cn";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const parse = (v: string) => (v === "" ? undefined : Math.min(3650, Math.max(0, Math.floor(Number(v)))));

export function AgeFilter({ min, max, onChange }: { min?: number; max?: number; onChange: (min?: number, max?: number) => void }) {
  const active = min !== undefined || max !== undefined;
  const summary = active ? `${min ?? 0}–${max ?? "∞"}d` : null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={cn("h-7 gap-1 px-2 text-xs font-normal", active && "border-foreground/40")}>
          Age{summary ? <span className="text-muted-foreground">{summary}</span> : null}
          <ChevronDown className="size-3 opacity-60" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-56" align="start">
        <p className="mb-2 text-xs text-muted-foreground">Days since the pull request was opened.</p>
        <div className="grid grid-cols-2 gap-2">
          <div className="grid gap-1">
            <Label htmlFor="age-min" className="text-xs">Min days</Label>
            <Input id="age-min" type="number" min={0} className="h-7" value={min ?? ""} onChange={(e) => onChange(parse(e.target.value), max)} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="age-max" className="text-xs">Max days</Label>
            <Input id="age-max" type="number" min={0} className="h-7" value={max ?? ""} onChange={(e) => onChange(min, parse(e.target.value))} />
          </div>
        </div>
        {active ? (
          <Button variant="ghost" size="sm" className="mt-2 h-7 w-full text-xs" onClick={() => onChange(undefined, undefined)}>
            Clear age
          </Button>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
