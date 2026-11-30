import { NotificationCentre } from "@/components/notifications/notification-centre";

export const dynamic = "force-dynamic";

export default function NotificationsPage() {
  return (
    <div className="flex flex-col gap-4 p-4">
      <div>
        <h1 className="text-base font-semibold">Notifications</h1>
        <p className="text-sm text-muted-foreground">Changes to pull requests you author, review or are asked to review.</p>
      </div>
      <NotificationCentre />
    </div>
  );
}
