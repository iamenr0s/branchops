"use client";

import { Send, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { EVENT_LABEL } from "@/lib/notifications/derive";
import {
  removeWebhookAction,
  saveWebhookAction,
  sendTestWebhookAction,
  setNotificationPrefAction,
  setWebhookEnabledAction,
} from "@/server/actions/user-settings";
import { NOTIFICATION_EVENTS, type NotificationChannel, type NotificationPrefs, type WebhookKind, type WebhookTargetView } from "@/types/settings";

const CHANNEL_LABEL: Record<NotificationChannel, string> = { inApp: "In-app", slack: "Slack", teams: "Teams" };
const KIND_LABEL: Record<WebhookKind, string> = { SLACK: "Slack", TEAMS: "Microsoft Teams" };
const KIND_HELP: Record<WebhookKind, string> = {
  SLACK: "Create an incoming webhook for a channel (Slack app → Incoming Webhooks) and paste its https://hooks.slack.com/… URL.",
  TEAMS: "In the channel, add the Workflows template “Post to a channel when a webhook request is received” and paste the URL it gives you.",
};
const EVENT_HINT: Record<(typeof NOTIFICATION_EVENTS)[number], string> = {
  REVIEW_REQUESTED: "Someone asks for your review",
  APPROVED: "Your pull request is approved",
  CHECKS_FAILED: "Checks fail on your pull request",
  READY_TO_MERGE: "Your pull request becomes ready to merge",
  MERGE_CONFLICT: "Your pull request gets merge conflicts",
  NEW_COMMENT: "New comments on pull requests you author or review",
  STALE: "Your pull request becomes stale",
};

function WebhookCard({ target, simulated }: { target: WebhookTargetView; simulated: boolean }) {
  const [url, setUrl] = useState("");
  const [pending, startTransition] = useTransition();
  const label = KIND_LABEL[target.kind];
  const note = simulated ? "Simulated: nothing is sent in demo mode." : undefined;
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, success: string) =>
    startTransition(async () => {
      const res = await fn();
      if (res.ok) toast.success(success, { description: note });
      else toast.error(`${label}: not completed`, { description: res.error });
    });

  return (
    <section aria-labelledby={`webhook-${target.kind}`} className="flex flex-col gap-2 rounded-md border p-3">
      <div className="flex items-center gap-2">
        <h3 id={`webhook-${target.kind}`} className="text-sm font-medium">{label}</h3>
        <span className={target.configured ? (target.enabled ? "text-xs text-success" : "text-xs text-muted-foreground") : "text-xs text-muted-foreground"}>
          {target.configured ? (target.enabled ? `Connected · ${target.host ?? "stored URL"}` : `Paused · ${target.host ?? "stored URL"}`) : "Not connected"}
        </span>
        {target.configured ? (
          <label className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
            <Switch
              checked={target.enabled}
              disabled={pending}
              onCheckedChange={(enabled) => run(() => setWebhookEnabledAction({ kind: target.kind, enabled }), enabled ? `${label} resumed` : `${label} paused`)}
              aria-label={`Send notifications to ${label}`}
            />
            Enabled
          </label>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">{KIND_HELP[target.kind]} The URL is stored encrypted and never shown again.</p>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const res = await saveWebhookAction({ kind: target.kind, url });
            if (res.ok) setUrl("");
            return res;
          }, `${label} webhook saved`);
        }}
      >
        <Input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder={target.configured ? "Paste a new URL to replace it" : "https://…"}
          aria-label={`${label} webhook URL`}
          className="h-8 min-w-64 flex-1 font-mono text-xs"
          autoComplete="off"
          spellCheck={false}
          maxLength={2000}
        />
        <Button type="submit" size="sm" className="h-8" disabled={pending || !url.trim()}>{target.configured ? "Replace" : "Connect"}</Button>
        {target.configured ? (
          <>
            <Button type="button" size="sm" variant="outline" className="h-8 gap-1" disabled={pending || !target.enabled} onClick={() => run(() => sendTestWebhookAction({ kind: target.kind }), `Test message sent to ${label}`)}>
              <Send className="size-3.5" aria-hidden />Send test
            </Button>
            <ConfirmAction
              title={`Disconnect ${label}?`}
              description="The stored webhook URL is deleted. To reconnect, you will need to paste the URL again."
              confirmLabel="Disconnect"
              destructive
              onConfirm={() => run(() => removeWebhookAction({ kind: target.kind }), `${label} disconnected`)}
              trigger={
                <Button type="button" size="sm" variant="ghost" className="h-8 gap-1 text-failure" disabled={pending}>
                  <Trash2 className="size-3.5" aria-hidden />Disconnect
                </Button>
              }
            />
          </>
        ) : null}
      </form>
    </section>
  );
}

export function NotificationSettings({ initialPrefs, targets, simulated }: { initialPrefs: NotificationPrefs; targets: WebhookTargetView[]; simulated: boolean }) {
  const [prefs, setPrefs] = useState(initialPrefs);
  const [, startTransition] = useTransition();
  const connected = new Set(targets.filter((t) => t.configured).map((t) => t.kind));

  const toggle = (event: (typeof NOTIFICATION_EVENTS)[number], channel: NotificationChannel, enabled: boolean) => {
    const previous = prefs;
    setPrefs((p) => ({ ...p, [event]: { ...p[event], [channel]: enabled } }));
    startTransition(async () => {
      const res = await setNotificationPrefAction({ event, channel, enabled });
      if (!res.ok) {
        setPrefs(previous);
        toast.error("Preference not saved", { description: res.error });
        return;
      }
      setPrefs(res.data);
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="prefs-heading" className="flex flex-col gap-2">
        <h2 id="prefs-heading" className="text-sm font-medium">What to notify about</h2>
        <div className="rounded-md border">
          <table className="w-full text-sm">
            <caption className="sr-only">Notification channels per event</caption>
            <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-1.5 text-left font-medium">Event</th>
                {(Object.keys(CHANNEL_LABEL) as NotificationChannel[]).map((c) => (
                  <th key={c} scope="col" className="px-3 py-1.5 text-center font-medium">{CHANNEL_LABEL[c]}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {NOTIFICATION_EVENTS.map((event) => (
                <tr key={event}>
                  <th scope="row" className="px-3 py-1.5 text-left font-normal">
                    {EVENT_LABEL[event]}
                    <span className="block text-xs text-muted-foreground">{EVENT_HINT[event]}</span>
                  </th>
                  {(Object.keys(CHANNEL_LABEL) as NotificationChannel[]).map((channel) => (
                    <td key={channel} className="px-3 py-1.5 text-center">
                      <Switch checked={prefs[event][channel]} onCheckedChange={(v) => toggle(event, channel, v)} aria-label={`${EVENT_LABEL[event]}: ${CHANNEL_LABEL[channel]}`} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {simulated ? <p className="text-xs text-muted-foreground">Demo mode: preference changes are simulated and kept in the demo only.</p> : null}
        {!connected.has("SLACK") || !connected.has("TEAMS") ? (
          <p className="text-xs text-muted-foreground">Slack and Teams switches take effect once that webhook is connected below.</p>
        ) : null}
      </section>
      <section aria-labelledby="webhooks-heading" className="flex flex-col gap-2">
        <h2 id="webhooks-heading" className="text-sm font-medium">Slack and Microsoft Teams</h2>
        {simulated ? <p className="text-xs text-muted-foreground">Demo mode: deliveries are simulated and recorded in the audit log as “Simulated”; nothing is sent.</p> : null}
        {targets.map((t) => <WebhookCard key={t.kind} target={t} simulated={simulated} />)}
      </section>
    </div>
  );
}
