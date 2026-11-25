"use client";

import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import type { PullsPayload } from "@/types/pr";

export const AUTO_REFRESH_MS = 60_000;

async function fetchPulls(): Promise<PullsPayload> {
  const res = await fetch("/api/pulls", { cache: "no-store" });
  if (res.status === 401) {
    // Full navigation on purpose: the session is gone, so drop all client state.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/sign-in");
    throw new Error("Sign in required");
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? (res.status === 502 ? "GitHub data could not be loaded" : `Request failed (${res.status})`));
  }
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
