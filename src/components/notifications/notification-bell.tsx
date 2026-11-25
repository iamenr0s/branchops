"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useNotifications } from "@/hooks/use-notifications";

export function NotificationBell() {
  const { data } = useNotifications();
  const unread = data?.unread ?? 0;
  return (
    <Button variant="ghost" size="icon" className="relative size-8" asChild>
      <Link href="/notifications" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}>
        <Bell className="size-4" aria-hidden />
        {unread ? (
          <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-foreground px-1 text-[10px] leading-4 font-medium text-background tabular-nums" aria-hidden>
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </Link>
    </Button>
  );
}
