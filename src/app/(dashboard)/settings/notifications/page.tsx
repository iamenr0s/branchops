import { redirect } from "next/navigation";
import { NotificationSettings } from "@/components/settings/notification-settings";
import { getRequestContext } from "@/server/context";
import { getPrefs, listTargets } from "@/server/services/notifications";

export const dynamic = "force-dynamic";

export default async function NotificationSettingsPage() {
  const ctx = await getRequestContext();
  if (ctx.mode === "anonymous") redirect("/sign-in");
  const [prefs, targets] = await Promise.all([getPrefs(ctx), listTargets(ctx)]);
  return (
    <div className="flex flex-col gap-4 p-4">
      <div>
        <h1 className="text-base font-semibold">Notification settings</h1>
        <p className="text-sm text-muted-foreground">Choose which events notify you, and where: in the app, in Slack or in Microsoft Teams.</p>
      </div>
      {/* Keyed so a server refresh after connecting a webhook resets the client state. */}
      <NotificationSettings key={targets.map((t) => `${t.kind}:${t.configured}:${t.enabled}`).join()} initialPrefs={prefs} targets={targets} simulated={ctx.mode === "demo"} />
    </div>
  );
}
