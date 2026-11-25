"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "sonner";
import { usePulls } from "@/hooks/use-pulls";
import { queryKeys } from "@/lib/query-keys";
import { markNotificationsReadAction } from "@/server/actions/user-settings";
import type { AppNotification } from "@/types/settings";

interface NotificationsPayload {
  items: AppNotification[];
  unread: number;
}

async function fetchNotifications(): Promise<NotificationsPayload> {
  const res = await fetch("/api/notifications", { cache: "no-store" });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Request failed (${res.status})`);
  }
  return res.json();
}

/** Notifications are recorded whenever the PR working set is read, so they refresh with it. */
export function useNotifications() {
  const queryClient = useQueryClient();
  const { dataUpdatedAt } = usePulls();
  useEffect(() => {
    if (dataUpdatedAt) void queryClient.invalidateQueries({ queryKey: queryKeys.notifications() });
  }, [dataUpdatedAt, queryClient]);
  return useQuery({ queryKey: queryKeys.notifications(), queryFn: fetchNotifications, staleTime: 15_000 });
}

export function useMarkRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (ids?: string[]) => {
      const res = await markNotificationsReadAction({ ids });
      if (!res.ok) throw new Error(res.error);
    },
    onError: (err) => toast.error("Could not mark as read", { description: err.message }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.notifications() }),
  });
}
