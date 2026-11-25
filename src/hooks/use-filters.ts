"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import { parseFilterParams, toSearchParams } from "@/lib/filters/url";
import { DEFAULT_FILTERS, type FilterState } from "@/lib/validation/filters";

/** Filter state lives in the URL so every view is shareable and survives reloads. */
export const SAVED_VIEW_PARAM = "sv";

export function useFilters() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const filters = useMemo(() => parseFilterParams(new URLSearchParams(params.toString())), [params]);

  const setFilters = useCallback(
    (next: FilterState | ((prev: FilterState) => FilterState), options: { savedView?: string | null } = {}) => {
      const value = typeof next === "function" ? next(filters) : next;
      const search = toSearchParams(value);
      // Keep the open PR panel when filters change.
      const pr = params.get("pr");
      if (pr) search.set("pr", pr);
      // Editing filters keeps the saved view selected (it shows as modified); `null` leaves it.
      const savedView = options.savedView === undefined ? params.get(SAVED_VIEW_PARAM) : options.savedView;
      if (savedView) search.set(SAVED_VIEW_PARAM, savedView);
      const query = search.toString();
      const url = `/${query ? `?${query}` : ""}`;
      // Replace while already on the dashboard (typing), push when arriving from another page.
      if (pathname === "/") router.replace(url, { scroll: false });
      else router.push(url);
    },
    [filters, params, pathname, router],
  );

  const patchFilters = useCallback((patch: Partial<FilterState>) => setFilters((f) => ({ ...f, ...patch })), [setFilters]);
  const resetFilters = useCallback(() => setFilters({ ...DEFAULT_FILTERS, view: filters.view }), [filters.view, setFilters]);

  const savedViewId = params.get(SAVED_VIEW_PARAM);
  return { filters, setFilters, patchFilters, resetFilters, savedViewId };
}
