"use server";

import { revalidatePath } from "next/cache";
import { NotFoundError } from "@/lib/data-source/types";
import { getDataSource } from "@/lib/data-source/factory";
import { DEFAULT_SCORING_RULES } from "@/lib/scoring/score";
import { scoringRulesSchema } from "@/lib/validation/scoring";
import {
  deleteViewInputSchema,
  markReadInputSchema,
  notificationPrefsInputSchema,
  renameViewInputSchema,
  saveViewInputSchema,
  updateViewFiltersInputSchema,
  webhookEnabledInputSchema,
  webhookInputSchema,
  webhookKindInputSchema,
} from "@/lib/validation/user-settings";
import type { ActionResult } from "@/server/actions/result";
import { getRequestContext } from "@/server/context";
import { writeAudit, type AuditInput } from "@/server/services/audit";
import { deliver, markRead, removeTarget, setPref, setTarget, setTargetEnabled } from "@/server/services/notifications";
import type { UserContext } from "@/server/services/pr-pipeline";
import { deleteView, renameView, saveView, setScoringRules, SettingsConflictError, updateViewFilters } from "@/server/services/user-settings";
import type { NotificationPrefs, SavedView, ScoringRules } from "@/types/settings";
import type { z } from "zod";

// Per-user settings writes. Like repository settings (ADR-016) they only touch our own database (or the
// demo store), are set-to-value idempotent and need no GitHub revalidation; they are validated, scoped
// to the caller and audited. Audit metadata never includes webhook URLs or filter contents.

function failure(err: unknown): { ok: false; error: string } {
  if (err instanceof SettingsConflictError || err instanceof NotFoundError) return { ok: false, error: err.message };
  return { ok: false, error: "The change could not be saved." };
}

/** validate → authenticate → run → audit → typed result. */
async function settingsAction<S extends z.ZodType, T>(
  schema: S,
  input: unknown,
  audit: (data: z.infer<S>) => Pick<AuditInput, "action" | "target" | "metadata">,
  run: (ctx: UserContext, data: z.infer<S>) => Promise<T>,
): Promise<ActionResult<T>> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const ctx = await getRequestContext();
  if (ctx.mode === "anonymous") return { ok: false, error: "Sign in required" };
  const actor = (await (await getDataSource(ctx)).getViewer()).login;
  const entry = audit(parsed.data);
  try {
    const data = await run(ctx, parsed.data);
    await writeAudit(ctx, { actor, ...entry, result: "SUCCESS" });
    return { ok: true, data, simulated: ctx.mode === "demo" };
  } catch (err) {
    await writeAudit(ctx, { actor, ...entry, result: "FAILURE", errorCode: err instanceof Error ? err.name : "UNKNOWN" });
    return failure(err);
  }
}

export async function saveViewAction(input: unknown): Promise<ActionResult<SavedView>> {
  return settingsAction(saveViewInputSchema, input, () => ({ action: "view.save", target: "saved-view" }), (ctx, d) => saveView(ctx, d.name, d.filters));
}

export async function renameViewAction(input: unknown): Promise<ActionResult<SavedView>> {
  return settingsAction(renameViewInputSchema, input, (d) => ({ action: "view.rename", target: d.id }), (ctx, d) => renameView(ctx, d.id, d.name));
}

export async function updateViewFiltersAction(input: unknown): Promise<ActionResult<SavedView>> {
  return settingsAction(updateViewFiltersInputSchema, input, (d) => ({ action: "view.update", target: d.id }), (ctx, d) => updateViewFilters(ctx, d.id, d.filters));
}

export async function deleteViewAction(input: unknown): Promise<ActionResult<null>> {
  return settingsAction(deleteViewInputSchema, input, (d) => ({ action: "view.delete", target: d.id }), async (ctx, d) => {
    await deleteView(ctx, d.id);
    return null;
  });
}

export async function updateScoringRulesAction(input: unknown): Promise<ActionResult<ScoringRules>> {
  return settingsAction(scoringRulesSchema, input, () => ({ action: "scoring.update", target: "scoring-rules" }), (ctx, rules) => setScoringRules(ctx, rules));
}

export async function resetScoringRulesAction(): Promise<ActionResult<ScoringRules>> {
  return settingsAction(scoringRulesSchema, DEFAULT_SCORING_RULES, () => ({ action: "scoring.reset", target: "scoring-rules" }), (ctx, rules) => setScoringRules(ctx, rules));
}

export async function setNotificationPrefAction(input: unknown): Promise<ActionResult<NotificationPrefs>> {
  return settingsAction(
    notificationPrefsInputSchema,
    input,
    (d) => ({ action: "notifications.preference", target: d.event, metadata: { channel: d.channel, enabled: d.enabled } }),
    (ctx, d) => setPref(ctx, d.event, d.channel, d.enabled),
  );
}

export async function markNotificationsReadAction(input: unknown): Promise<ActionResult<null>> {
  // Read state is not worth an audit entry; still validated and scoped to the caller.
  const parsed = markReadInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const ctx = await getRequestContext();
  if (ctx.mode === "anonymous") return { ok: false, error: "Sign in required" };
  await markRead(ctx, parsed.data.ids);
  return { ok: true, data: null, simulated: ctx.mode === "demo" };
}

export async function saveWebhookAction(input: unknown): Promise<ActionResult<null>> {
  const result = await settingsAction(webhookInputSchema, input, (d) => ({ action: "notifications.webhook.save", target: d.kind.toLowerCase() }), async (ctx, d) => {
    await setTarget(ctx, d.kind, d.url);
    return null;
  });
  revalidatePath("/settings/notifications");
  return result;
}

export async function setWebhookEnabledAction(input: unknown): Promise<ActionResult<null>> {
  const result = await settingsAction(
    webhookEnabledInputSchema,
    input,
    (d) => ({ action: "notifications.webhook.enable", target: d.kind.toLowerCase(), metadata: { enabled: d.enabled } }),
    async (ctx, d) => {
      await setTargetEnabled(ctx, d.kind, d.enabled);
      return null;
    },
  );
  revalidatePath("/settings/notifications");
  return result;
}

export async function removeWebhookAction(input: unknown): Promise<ActionResult<null>> {
  const result = await settingsAction(webhookKindInputSchema, input, (d) => ({ action: "notifications.webhook.remove", target: d.kind.toLowerCase() }), async (ctx, d) => {
    await removeTarget(ctx, d.kind);
    return null;
  });
  revalidatePath("/settings/notifications");
  return result;
}

/** Sends a test message to the stored webhook (simulated in demo mode); the delivery itself is audited. */
export async function sendTestWebhookAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = webhookKindInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const ctx = await getRequestContext();
  if (ctx.mode === "anonymous") return { ok: false, error: "Sign in required" };
  const actor = (await (await getDataSource(ctx)).getViewer()).login;
  const res = await deliver(ctx, actor, parsed.data.kind, { title: "PR Command Centre: test notification", url: null }, { action: "notifications.webhook.test", target: parsed.data.kind.toLowerCase() });
  if (res.ok) return { ok: true, data: null, simulated: ctx.mode === "demo" };
  const message: Record<string, string> = {
    NOT_CONFIGURED: "Save and enable the webhook first.",
    NETWORK: "The webhook could not be reached.",
    URL_NOT_ALLOWED: "The stored URL is no longer allowed. Save it again.",
    UNREADABLE_URL: "The stored URL can no longer be decrypted. Save it again.",
  };
  return { ok: false, error: message[res.code] ?? `The webhook rejected the message (${res.code.replace("HTTP_", "HTTP ")}).` };
}
