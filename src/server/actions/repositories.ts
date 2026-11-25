"use server";

import { revalidatePath } from "next/cache";
import { getDataSource } from "@/lib/data-source/factory";
import { NotFoundError } from "@/lib/data-source/types";
import { GitHubError } from "@/lib/github/errors";
import { repoSettingsInputSchema } from "@/lib/validation/settings";
import type { ActionResult } from "@/server/actions/result";
import { getRequestContext } from "@/server/context";
import { writeAudit } from "@/server/services/audit";
import type { Repository } from "@/types/pr";

// Settings writes only touch our own database (never GitHub) and are idempotent by nature (set-to-value),
// so the pipeline's idempotency-key and GitHub-revalidation steps do not apply here.

function errorMessage(err: unknown): string {
  if (err instanceof GitHubError) return err.userMessage;
  if (err instanceof NotFoundError) return err.message;
  return "The change could not be saved.";
}

export async function updateRepositorySettings(input: unknown): Promise<ActionResult<Repository>> {
  const parsed = repoSettingsInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const ctx = await getRequestContext();
  if (ctx.mode === "anonymous") return { ok: false, error: "Sign in required" };
  const source = await getDataSource(ctx);
  const viewer = await source.getViewer();
  const { repoId, patch } = parsed.data;
  try {
    // The data source enforces isolation: it only updates repositories linked to this user's accounts.
    const repo = await source.updateRepositorySettings(repoId, patch);
    await writeAudit(ctx, { actor: viewer.login, action: "repository.settings.update", target: repoId, result: "SUCCESS", metadata: { ...patch } });
    revalidatePath("/settings/repositories");
    return { ok: true, data: repo, simulated: source.mode === "demo" };
  } catch (err) {
    await writeAudit(ctx, { actor: viewer.login, action: "repository.settings.update", target: repoId, result: "FAILURE", errorCode: err instanceof GitHubError ? err.code : err instanceof NotFoundError ? "NOT_FOUND" : "UNKNOWN" });
    return { ok: false, error: errorMessage(err) };
  }
}

export async function rediscoverRepositories(): Promise<ActionResult<{ repositories: number }>> {
  const ctx = await getRequestContext();
  if (ctx.mode === "anonymous") return { ok: false, error: "Sign in required" };
  const source = await getDataSource(ctx);
  const viewer = await source.getViewer();
  try {
    const repositories = await source.discoverRepositories();
    await writeAudit(ctx, { actor: viewer.login, action: "repository.discover", target: viewer.login, result: "SUCCESS", metadata: { repositories } });
    revalidatePath("/settings", "layout");
    return { ok: true, data: { repositories }, simulated: source.mode === "demo" };
  } catch (err) {
    await writeAudit(ctx, { actor: viewer.login, action: "repository.discover", target: viewer.login, result: "FAILURE", errorCode: err instanceof GitHubError ? err.code : "UNKNOWN" });
    return { ok: false, error: errorMessage(err) };
  }
}
