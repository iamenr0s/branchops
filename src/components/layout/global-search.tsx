"use client";

import { Search } from "lucide-react";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { useFilters } from "@/hooks/use-filters";

export const GLOBAL_SEARCH_ID = "global-search";

export function GlobalSearch() {
  const { filters, patchFilters } = useFilters();
  // Local draft while typing (the URL lags a little); otherwise mirror the URL, so changes made elsewhere
  // (palette, back/forward, clearing filters) show up.
  const [draft, setDraft] = useState<string | null>(null);
  if (draft !== null && draft === filters.q) setDraft(null);
  const value = draft ?? filters.q;

  return (
    <div className="relative w-full max-w-md">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input
        id={GLOBAL_SEARCH_ID}
        type="search"
        value={value}
        onChange={(e) => {
          setDraft(e.target.value);
          patchFilters({ q: e.target.value.slice(0, 200) });
        }}
        placeholder="Search pull requests, repos, authors, #123…"
        aria-label="Search pull requests"
        aria-keyshortcuts="/"
        className="h-8 pl-8"
      />
    </div>
  );
}
