"use server";

import { getDataSource } from "@/lib/data-source/factory";
import { runActionInputSchema } from "@/lib/validation/pr-actions";
import { getRequestContext } from "@/server/context";
import { executePrAction, type PipelineResult } from "@/server/services/pr-pipeline";

/**
 * The mutation pipeline (ADR-002) for every PR write:
 * validate → authenticate → idempotency → revalidate against fresh state → execute → audit → typed result.
 */
export async function runPullRequestAction(input: unknown): Promise<PipelineResult> {
  const parsed = runActionInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const { prId, action, idempotencyKey } = parsed.data;

  const ctx = await getRequestContext();
  if (ctx.mode === "anonymous") return { ok: false, error: "Sign in required" };
  const source = await getDataSource(ctx);
  const viewer = await source.getViewer();
  return executePrAction(ctx, source, viewer.login, prId, action, idempotencyKey);
}
