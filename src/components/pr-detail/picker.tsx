"use client";

import { Check, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { ActionButton } from "@/components/pr-detail/action-button";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Eligibility } from "@/lib/pr/eligibility";

export interface PickerOption {
  value: string;
  label: React.ReactNode;
  /** Shown checked and not toggleable (e.g. an already requested reviewer when removal is not supported). */
  locked?: boolean;
}

/**
 * Multi-select popover that applies a diff (add/remove) on "Apply". `canApply` revalidates the pending diff
 * with the shared eligibility rules before the request is sent.
 */
export function Picker({
  label, icon: Icon, options, selected, onApply, canOpen, canApply, pending, allowRemove = true,
}: {
  label: string;
  icon: LucideIcon;
  options: PickerOption[];
  selected: string[];
  onApply: (add: string[], remove: string[]) => Promise<unknown>;
  canOpen: Eligibility;
  canApply: (add: string[], remove: string[]) => Eligibility;
  pending: boolean;
  allowRemove?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Set<string>>(new Set(selected));
  const add = [...draft].filter((v) => !selected.includes(v));
  const remove = allowRemove ? selected.filter((v) => !draft.has(v)) : [];
  const verdict = canApply(add, remove);

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setDraft(new Set(selected));
      }}
    >
      <PopoverTrigger asChild>
        <ActionButton eligibility={canOpen}>
          <Icon className="size-3.5" aria-hidden />{label}
        </ActionButton>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder={`Filter ${label.toLowerCase()}`} aria-label={`Filter ${label.toLowerCase()}`} />
          <CommandList className="max-h-60">
            <CommandEmpty>No matches.</CommandEmpty>
            <CommandGroup>
              {options.map((o) => {
                const checked = draft.has(o.value);
                const locked = o.locked || (!allowRemove && selected.includes(o.value));
                return (
                  <CommandItem
                    key={o.value}
                    value={o.value}
                    disabled={locked}
                    onSelect={() => {
                      const next = new Set(draft);
                      if (checked) next.delete(o.value);
                      else next.add(o.value);
                      setDraft(next);
                    }}
                  >
                    <Check className={checked ? "size-3.5" : "size-3.5 opacity-0"} aria-hidden />
                    {o.label}
                    {checked ? <span className="sr-only"> (selected)</span> : null}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
        <div className="flex items-center gap-2 border-t p-2">
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" role="status">
            {add.length + remove.length === 0 ? "No changes" : !verdict.allowed ? verdict.reason : `${add.length} to add, ${remove.length} to remove`}
          </span>
          <Button
            size="sm"
            className="h-7"
            disabled={!verdict.allowed || pending}
            onClick={async () => {
              await onApply(add, remove).then(() => setOpen(false), () => undefined);
            }}
          >
            Apply
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
