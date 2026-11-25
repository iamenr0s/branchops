"use client";

import { cn } from "cn";
import { Bell, CheckCheck, Settings } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { EVENT_LABEL } from "@/lib/notifications/derive";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { RelativeTime } from "@/components/shared/relative-time";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useMarkRead, useNotifications } from "@/hooks/use-notifications";
import type { NotificationEvent } from "@/types/settings";

const TONE: Record<NotificationEvent, string> = {
  REVIEW_REQUESTED: "bg-pending",
  APPROVED: "bg-success",
  CHECKS_FAILED: "bg-failure",
  READY_TO_MERGE: "bg-success",
  MERGE_CONFLICT: "bg-failure",
  NEW_COMMENT: "bg-muted-foreground",
  STALE: "bg-pending",
};

/** In-app notification centre (§10). Opening one marks it read and opens the PR panel on the dashboard. */
export function NotificationCentre() {
  const { data, isPending, isError, error, refetch } = useNotifications();
  const markRead = useMarkRead();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const now = new Date();

  if (isPending) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading notifications">
        {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}
      </div>
    );
  }
  if (isError) return <ErrorState title="Notifications could not be loaded" message={error.message} onRetry={() => void refetch()} />;

  const items = unreadOnly ? data.items.filter((n) => !n.read) : data.items;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Show">
          {([false, true] as const).map((u) => (
            <Button key={String(u)} size="sm" variant={unreadOnly === u ? "secondary" : "ghost"} className="h-6 px-2 text-xs" aria-pressed={unreadOnly === u} onClick={() => setUnreadOnly(u)}>
              {u ? `Unread (${data.unread})` : "All"}
            </Button>
          ))}
        </div>
        <Button size="sm" variant="outline" className="ml-auto h-7 gap-1 text-xs" disabled={data.unread === 0 || markRead.isPending} onClick={() => markRead.mutate(undefined)}>
          <CheckCheck className="size-3.5" aria-hidden />Mark all as read
        </Button>
        <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" asChild>
          <Link href="/settings/notifications"><Settings className="size-3.5" aria-hidden />Preferences</Link>
        </Button>
      </div>
      {items.length === 0 ? (
        <EmptyState
          icon={Bell}
          title={unreadOnly ? "You are all caught up" : "No notifications yet"}
          description="Review requests, approvals, failed checks, PRs becoming ready, merge conflicts, new comments and stale PRs show up here as they happen."
        />
      ) : (
        <ul className="divide-y rounded-md border" aria-label="Notifications">
          {items.map((n) => (
            <li key={n.id} className={cn("flex items-center gap-3 px-3 py-2 text-sm", !n.read && "bg-accent/40")}>
              <span className={cn("size-2 shrink-0 rounded-full", TONE[n.event])} aria-hidden />
              <Link
                href={`/?pr=${encodeURIComponent(n.prId)}`}
                onClick={() => !n.read && markRead.mutate([n.id])}
                className={cn("min-w-0 flex-1 truncate rounded outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring", !n.read && "font-medium")}
              >
                {n.title}
              </Link>
              <span className="sr-only shrink-0 text-xs text-muted-foreground sm:not-sr-only">{EVENT_LABEL[n.event]}</span>
              <span className="shrink-0 text-xs text-muted-foreground"><RelativeTime iso={n.createdAt} now={now} /></span>
              {!n.read ? (
                <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => markRead.mutate([n.id])} aria-label={`Mark “${n.title}” as read`}>
                  Mark read
                </Button>
              ) : <span className="sr-only">Read</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
