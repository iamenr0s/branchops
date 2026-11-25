"use client";

import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import type { PullsPayload } from "@/types/pr";

export const AUTO_REFRESH_MS = 60_000;

async function fetchPulls(): Promise<PullsPayload> {
  const res = await fetch("/api/pulls", { cache: "no-store" });
  if (!res.ok) throw new Error(res.status === 502 ? "GitHub data could not be loaded" : `Request failed (${res.status})`);
  return res.json();
}

export function usePulls(initialData?: PullsPayload) {
  return useQuery({
    queryKey: queryKeys.pulls(),
    queryFn: fetchPulls,
    initialData,
    initialDataUpdatedAt: initialData ? new Date(initialData.fetchedAt).getTime() : undefined,
    staleTime: 30_000,
    refetchInterval: AUTO_REFRESH_MS,
  });
}
