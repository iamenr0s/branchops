"use client";

import { cn } from "cn";
import { Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export interface FilterOption {
  value: string;
  label: string;
}

export function MultiSelectFilter({
  label,
  options,
  selected,
  onChange,
  searchable = true,
}: {
  label: string;
  options: FilterOption[];
  selected: string[];
  onChange: (values: string[]) => void;
  searchable?: boolean;
}) {
  const toggle = (value: string) =>
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={cn("h-7 gap-1 px-2 text-xs font-normal", selected.length > 0 && "border-foreground/40")}>
          {label}
          {selected.length > 0 ? <span className="rounded bg-primary px-1 text-[0.65rem] text-primary-foreground tabular-nums">{selected.length}</span> : null}
          <ChevronDown className="size-3 opacity-60" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <Command>
          {searchable ? <CommandInput placeholder={`Filter ${label.toLowerCase()}…`} className="h-8" /> : null}
          <CommandList>
            <CommandEmpty>No matches.</CommandEmpty>
            <CommandGroup>
              {options.map((o) => {
                const checked = selected.includes(o.value);
                return (
                  <CommandItem key={o.value} value={o.label} onSelect={() => toggle(o.value)} aria-checked={checked}>
                    <span className={cn("flex size-4 items-center justify-center rounded-sm border", checked && "border-primary bg-primary text-primary-foreground")}>
                      {checked ? <Check className="size-3" aria-hidden /> : null}
                    </span>
                    <span className="truncate">{o.label}</span>
                    <span className="sr-only">{checked ? ", selected" : ""}</span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
          {selected.length > 0 ? (
            <div className="border-t p-1">
              <Button variant="ghost" size="sm" className="h-7 w-full text-xs" onClick={() => onChange([])}>
                Clear {label.toLowerCase()}
              </Button>
            </div>
          ) : null}
        </Command>
      </PopoverContent>
    </Popover>
  );
}
