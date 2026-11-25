import "server-only";
import { createHash } from "node:crypto";
import type { RequestContext } from "@/server/context";
import { prisma } from "@/server/db/prisma";
import { Prisma } from "@/generated/prisma/client";

const TTL_MS = 24 * 60 * 60_000;
const DEMO_MAX_KEYS = 1_000;

export type IdempotencyStart<T> =
  | { status: "new" }
  | { status: "completed"; result: T }
  | { status: "in-progress" }
  | { status: "mismatch" };

export const requestHash = (payload: unknown) => createHash("sha256").update(JSON.stringify(payload)).digest("hex");

// shortcut: demo keys live in process memory (demo needs no database); fine for a single-process demo.
const g = globalThis as unknown as { __prccDemoIdem?: Map<string, { hash: string; done: boolean; result?: unknown; expiresAt: number }> };
const demoKeys = () => (g.__prccDemoIdem ??= new Map());

/** Claims the key for this request. A repeat of a finished request returns its stored result. */
export async function beginIdempotent<T>(ctx: RequestContext, key: string, action: string, hash: string): Promise<IdempotencyStart<T>> {
  const now = Date.now();
  if (ctx.mode !== "github") {
    const keys = demoKeys();
    for (const [k, v] of keys) if (v.expiresAt < now) keys.delete(k);
    const existing = keys.get(key);
    if (!existing) {
      // Bounded: demo mode is open to anonymous visitors (Map iterates oldest first).
      while (keys.size >= DEMO_MAX_KEYS) keys.delete(keys.keys().next().value!);
      keys.set(key, { hash, done: false, expiresAt: now + TTL_MS });
      return { status: "new" };
    }
    if (existing.hash !== hash) return { status: "mismatch" };
    return existing.done ? { status: "completed", result: existing.result as T } : { status: "in-progress" };
  }

  try {
    await prisma.idempotencyKey.create({ data: { userId: ctx.userId, key, action, requestHash: hash, expiresAt: new Date(now + TTL_MS) } });
    return { status: "new" };
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
  }
  const existing = await prisma.idempotencyKey.findUnique({ where: { userId_key: { userId: ctx.userId, key } } });
  if (!existing) return { status: "in-progress" };
  if (existing.requestHash !== hash) return { status: "mismatch" };
  return existing.status === "COMPLETED" ? { status: "completed", result: existing.result as T } : { status: "in-progress" };
}

export async function completeIdempotent(ctx: RequestContext, key: string, result: unknown): Promise<void> {
  if (ctx.mode !== "github") {
    const entry = demoKeys().get(key);
    if (entry) Object.assign(entry, { done: true, result });
    return;
  }
  await prisma.idempotencyKey.update({
    where: { userId_key: { userId: ctx.userId, key } },
    data: { status: "COMPLETED", result: result as Prisma.InputJsonValue },
  });
  // Opportunistic cleanup keeps the table small without a separate job.
  await prisma.idempotencyKey.deleteMany({ where: { userId: ctx.userId, expiresAt: { lt: new Date() } } });
}

/** Releases the key after a failure or rejection so the same intent can be retried. */
export async function releaseIdempotent(ctx: RequestContext, key: string): Promise<void> {
  if (ctx.mode !== "github") {
    demoKeys().delete(key);
    return;
  }
  await prisma.idempotencyKey.deleteMany({ where: { userId: ctx.userId, key, status: "PENDING" } });
}
