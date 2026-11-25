import "server-only";
import type { RequestContext } from "@/server/context";
import { prisma } from "@/server/db/prisma";

export interface AuditInput {
  actor: string;
  action: string;
  target: string;
  result: "SUCCESS" | "FAILURE" | "REJECTED";
  errorCode?: string;
  /** Small, non-sensitive metadata only: never tokens or repository content. */
  metadata?: Record<string, string | number | boolean | null | undefined>;
}

export interface DemoAuditEntry extends AuditInput {
  simulated: true;
  createdAt: string;
}

// shortcut: demo audit entries live in process memory next to the demo store (no DB needed for demo);
// the audit-log UI (Phase 3) reads them through the same service.
const g = globalThis as unknown as { __prccDemoAudit?: DemoAuditEntry[] };
const DEMO_AUDIT_MAX = 500;

export async function writeAudit(ctx: RequestContext, entry: AuditInput): Promise<void> {
  if (ctx.mode === "github") {
    await prisma.auditLog.create({ data: { userId: ctx.userId, simulated: false, ...entry } });
    return;
  }
  const log = (g.__prccDemoAudit ??= []);
  log.unshift({ ...entry, simulated: true, createdAt: new Date().toISOString() });
  log.length = Math.min(log.length, DEMO_AUDIT_MAX);
}

export function demoAuditLog(): readonly DemoAuditEntry[] {
  return g.__prccDemoAudit ?? [];
}
