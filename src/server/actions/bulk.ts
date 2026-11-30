"use server";

import { getDataSource } from "@/lib/data-source/factory";
import { checkAction } from "@/lib/pr/eligibility";
import { previewBulkInputSchema, runBulkInputSchema } from "@/lib/validation/bulk";
import type { ActionResult } from "@/server/actions/result";
import { getRequestContext } from "@/server/context";
import { errorInfo, executePrAction } from "@/server/services/pr-pipeline";

export interface BulkPreviewItem {
  prId: string;
  title: string;
  eligible: boolean;
  /** Why it would be skipped; null when eligible. */
  reason: string | null;
}

export type BulkItemResult = { prId: string; ok: true; message: string } | { prId: string; ok: false; error: string };

const PREVIEW_CONCURRENCY = 4;

// One bulk preview or run per user at a time: each can fan out to ~100 GitHub requests.
// shortcut: per process, like the PR cache (ADR-014); move to a shared lock when running replicas.
const g = globalThis as unknown as { __prccBulkLocks?: Set<string> };
const locks = () => (g.__prccBulkLocks ??= new Set());
const BUSY = { ok: false as const, error: "Another bulk operation is still running. Wait for it to finish." };

async function withBulkLock<T>(owner: string, fn: () => Promise<T>): Promise<T | typeof BUSY> {
  if (locks().has(owner)) return BUSY;
  locks().add(owner);
  try {
    return await fn();
  } finally {
    locks().delete(owner);
  }
}

async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/**
 * Read-only: eligibility and blockers for every selected PR against fresh (uncached) state, shown in the
 * confirmation modal. Execution revalidates again per PR, so this is advisory only.
 */
export async function previewBulkAction(input: unknown): Promise<ActionResult<BulkPreviewItem[]>> {
  const parsed = previewBulkInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const ctx = await getRequestContext();
  if (ctx.mode === "anonymous") return { ok: false, error: "Sign in required" };
  const owner = ctx.mode === "github" ? ctx.userId : "demo";
  return withBulkLock(owner, async () => {
    const source = await getDataSource(ctx);
    const viewer = (await source.getViewer()).login;
    const { action, prIds } = parsed.data;
    const items = await mapLimited(prIds, PREVIEW_CONCURRENCY, async (prId): Promise<BulkPreviewItem> => {
      try {
        const detail = await source.getPullRequestDetail(prId);
        const verdict = checkAction(detail, viewer, action);
        return { prId, title: detail.pr.title, eligible: verdict.allowed, reason: verdict.allowed ? null : verdict.reason };
      } catch (err) {
        return { prId, title: prId, eligible: false, reason: errorInfo(err).message };
      }
    });
    return { ok: true as const, data: items, simulated: source.mode === "demo" };
  });
}

/**
 * Bulk operation (§6): runs the full mutation pipeline once per PR, sequentially (a merge can change the
 * next PR's merge state; sequential also respects GitHub's content-creation limits). Every PR is
 * revalidated immediately before its own write and gets its own result and audit entry.
 */
export async function runBulkAction(input: unknown): Promise<ActionResult<BulkItemResult[]>> {
  const parsed = runBulkInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const ctx = await getRequestContext();
  if (ctx.mode === "anonymous") return { ok: false, error: "Sign in required" };
  const owner = ctx.mode === "github" ? ctx.userId : "demo";
  return withBulkLock(owner, async () => {
    const source = await getDataSource(ctx);
    const viewer = (await source.getViewer()).login;
    const { action, items } = parsed.data;
    const results: BulkItemResult[] = [];
    for (const { prId, idempotencyKey } of items) {
      const r = await executePrAction(ctx, source, viewer, prId, action, idempotencyKey, { bulk: true });
      results.push(r.ok ? { prId, ok: true, message: r.data.message } : { prId, ok: false, error: r.error });
    }
    return { ok: true as const, data: results, simulated: source.mode === "demo" };
  });
}
