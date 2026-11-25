"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { toast } from "sonner";
import { queryKeys } from "@/lib/query-keys";

export function useRefresh() {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    // Bypass the server cache first; a failure here still lets the refetch show cached data.
    await fetch("/api/sync", { method: "POST" }).catch(() => undefined);
    await queryClient.refetchQueries({ queryKey: queryKeys.pulls() });
    const state = queryClient.getQueryState(queryKeys.pulls());
    if (state?.status === "error") toast.error("Refresh failed", { description: "Showing the last data that loaded." });
    else toast.success("Pull requests refreshed");
  }, [queryClient]);
}
