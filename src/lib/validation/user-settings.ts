import { z } from "zod";
import { filterStateSchema } from "@/lib/validation/filters";
import { NOTIFICATION_CHANNELS, NOTIFICATION_EVENTS } from "@/types/settings";

const viewName = z.string().trim().min(1, "Name the view").max(60);
const id = z.string().trim().min(1).max(64);

export const saveViewInputSchema = z.object({ name: viewName, filters: filterStateSchema });
export const renameViewInputSchema = z.object({ id, name: viewName });
export const updateViewFiltersInputSchema = z.object({ id, filters: filterStateSchema });
export const deleteViewInputSchema = z.object({ id });

export const notificationPrefsInputSchema = z.object({
  event: z.enum(NOTIFICATION_EVENTS),
  channel: z.enum(NOTIFICATION_CHANNELS),
  enabled: z.boolean(),
});

export const markReadInputSchema = z.object({ ids: z.array(id).max(500).optional() });

/**
 * Incoming-webhook hosts we will POST to. Fixed allowlist (no user-chosen hosts) so the server cannot be
 * pointed at internal addresses (SSRF). Teams covers Workflows (Power Automate) and legacy connectors.
 */
export const WEBHOOK_HOSTS = {
  SLACK: [/^hooks\.slack\.com$/],
  TEAMS: [/\.webhook\.office\.com$/, /\.logic\.azure\.com$/, /\.api\.powerplatform\.com$/],
} as const;

export function isAllowedWebhookUrl(kind: keyof typeof WEBHOOK_HOSTS, raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  if (url.port && url.port !== "443") return false;
  return WEBHOOK_HOSTS[kind].some((re) => re.test(url.hostname.toLowerCase()));
}

const kind = z.enum(["SLACK", "TEAMS"]);
export const webhookInputSchema = z
  .object({ kind, url: z.string().trim().max(2_000) })
  .refine((v) => isAllowedWebhookUrl(v.kind, v.url), {
    message: "Use an https incoming-webhook URL from Slack (hooks.slack.com) or Microsoft Teams Workflows",
    path: ["url"],
  });
export const webhookKindInputSchema = z.object({ kind });
export const webhookEnabledInputSchema = z.object({ kind, enabled: z.boolean() });
