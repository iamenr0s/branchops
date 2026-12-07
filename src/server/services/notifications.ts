import "server-only";
import { decrypt, encrypt } from "@/lib/crypto/encryption";
import { NotFoundError } from "@/lib/data-source/types";
import { deriveEvents, routeEvent, type DerivedEvent, type Snapshot } from "@/lib/notifications/derive";
import { postWebhook, WebhookDeliveryError, type WebhookMessage } from "@/lib/notifications/deliver";
import { prisma } from "@/server/db/prisma";
import { writeAudit } from "@/server/services/audit";
import { beginIdempotent, completeIdempotent, requestHash } from "@/server/services/idempotency";
import type { UserContext } from "@/server/services/pr-pipeline";
import type { PullRequest } from "@/types/pr";
import {
  NOTIFICATION_EVENTS,
  type AppNotification,
  type NotificationChannel,
  type NotificationEvent,
  type NotificationPrefs,
  type WebhookKind,
  type WebhookTargetView,
} from "@/types/settings";

// In-app notifications, preferences and Slack/Teams targets: Postgres in live mode, process memory in
// demo mode (ADR-022). Webhook deliveries in demo mode are simulated and recorded as such in the audit log.

const KINDS: WebhookKind[] = ["SLACK", "TEAMS"];
const CHANNEL_KIND: Record<"slack" | "teams", WebhookKind> = { slack: "SLACK", teams: "TEAMS" };
const DEMO_MAX = 200;
/** Per target and observation; the rest is summarised in one digest message (Slack allows ~1 message/s). */
const MAX_SENDS_PER_TARGET = 10;

export function defaultPrefs(): NotificationPrefs {
  return Object.fromEntries(NOTIFICATION_EVENTS.map((e) => [e, { inApp: true, slack: false, teams: false }])) as NotificationPrefs;
}

interface DemoState {
  prefs: NotificationPrefs;
  items: Array<AppNotification & { dedupeKey: string }>;
  targets: Map<WebhookKind, { host: string; enabled: boolean }>;
}
// shortcut: demo notifications are shared by all demo visitors, like the demo store (ADR-008).
const g = globalThis as unknown as { __prccDemoNotify?: DemoState; __prccNotifySnapshots?: Map<string, Snapshot> };
const demo = (): DemoState => (g.__prccDemoNotify ??= { prefs: defaultPrefs(), items: [], targets: new Map() });
const snapshots = () => (g.__prccNotifySnapshots ??= new Map());

const urlContext = (userId: string, kind: WebhookKind) => `webhook-target:${userId}:${kind}`;
const hostOf = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
};

export async function getPrefs(ctx: UserContext): Promise<NotificationPrefs> {
  if (ctx.mode === "demo") return structuredClone(demo().prefs);
  const prefs = defaultPrefs();
  for (const row of await prisma.notificationPreference.findMany({ where: { userId: ctx.userId } })) {
    prefs[row.event] = { inApp: row.inApp, slack: row.slack, teams: row.teams };
  }
  return prefs;
}

export async function setPref(ctx: UserContext, event: NotificationEvent, channel: NotificationChannel, enabled: boolean): Promise<NotificationPrefs> {
  if (ctx.mode === "demo") {
    // Spread, not nested assignment: a key can only become an own property, never reach Object.prototype.
    const state = demo();
    state.prefs = { ...state.prefs, [event]: { ...state.prefs[event], [channel]: enabled } };
    return getPrefs(ctx);
  }
  const current = (await getPrefs(ctx))[event];
  const data = { ...current, [channel]: enabled };
  await prisma.notificationPreference.upsert({
    where: { userId_event: { userId: ctx.userId, event } },
    create: { userId: ctx.userId, event, ...data },
    update: data,
  });
  return getPrefs(ctx);
}

export async function listNotifications(ctx: UserContext, limit = 100): Promise<{ items: AppNotification[]; unread: number }> {
  if (ctx.mode === "demo") {
    const items = demo().items;
    return {
      items: items.slice(0, limit).map((n) => ({ id: n.id, event: n.event, prId: n.prId, title: n.title, url: n.url, read: n.read, createdAt: n.createdAt })),
      unread: items.filter((n) => !n.read).length,
    };
  }
  const [rows, unread] = await Promise.all([
    prisma.notification.findMany({ where: { userId: ctx.userId }, orderBy: { createdAt: "desc" }, take: limit }),
    prisma.notification.count({ where: { userId: ctx.userId, readAt: null } }),
  ]);
  return {
    items: rows.map((r) => ({ id: r.id, event: r.event, prId: r.prKey, title: r.title, url: r.url, read: r.readAt !== null, createdAt: r.createdAt.toISOString() })),
    unread,
  };
}

/** Marks the given notifications (or all) as read; only the caller's own rows are touched. */
export async function markRead(ctx: UserContext, ids?: string[]): Promise<void> {
  if (ctx.mode === "demo") {
    for (const n of demo().items) if (!ids || ids.includes(n.id)) n.read = true;
    return;
  }
  await prisma.notification.updateMany({ where: { userId: ctx.userId, readAt: null, ...(ids ? { id: { in: ids } } : {}) }, data: { readAt: new Date() } });
}

export async function listTargets(ctx: UserContext): Promise<WebhookTargetView[]> {
  if (ctx.mode === "demo") {
    return KINDS.map((kind) => {
      const t = demo().targets.get(kind);
      return { kind, configured: !!t, enabled: t?.enabled ?? false, host: t?.host ?? null };
    });
  }
  const rows = await prisma.webhookTarget.findMany({ where: { userId: ctx.userId } });
  return KINDS.map((kind) => {
    const row = rows.find((r) => r.kind === kind);
    let host: string | null = null;
    if (row) {
      try {
        host = hostOf(decrypt(row.urlEnc, urlContext(ctx.userId, kind)));
      } catch {
        host = null; // Unreadable (key removed): shown as configured; saving a new URL replaces it.
      }
    }
    return { kind, configured: !!row, enabled: row?.enabled ?? false, host };
  });
}

/** Stores the URL encrypted (bound to user and kind). The caller has validated it against the host allowlist. */
export async function setTarget(ctx: UserContext, kind: WebhookKind, url: string): Promise<void> {
  if (ctx.mode === "demo") {
    demo().targets.set(kind, { host: hostOf(url) ?? "", enabled: true });
    return;
  }
  const urlEnc = encrypt(url, urlContext(ctx.userId, kind));
  await prisma.webhookTarget.upsert({ where: { userId_kind: { userId: ctx.userId, kind } }, create: { userId: ctx.userId, kind, urlEnc }, update: { urlEnc, enabled: true } });
}

export async function setTargetEnabled(ctx: UserContext, kind: WebhookKind, enabled: boolean): Promise<void> {
  if (ctx.mode === "demo") {
    const t = demo().targets.get(kind);
    if (!t) throw new NotFoundError("Webhook");
    t.enabled = enabled;
    return;
  }
  const { count } = await prisma.webhookTarget.updateMany({ where: { userId: ctx.userId, kind }, data: { enabled } });
  if (count === 0) throw new NotFoundError("Webhook");
}

export async function removeTarget(ctx: UserContext, kind: WebhookKind): Promise<void> {
  if (ctx.mode === "demo") {
    demo().targets.delete(kind);
    return;
  }
  await prisma.webhookTarget.deleteMany({ where: { userId: ctx.userId, kind } });
}

/** Delivers one message to the user's target. Demo mode simulates it (nothing leaves the server). */
export async function deliver(ctx: UserContext, actor: string, kind: WebhookKind, message: WebhookMessage, audit: { action: string; target: string; event?: string }): Promise<{ ok: true } | { ok: false; code: string }> {
  const base = { actor, action: audit.action, target: audit.target, metadata: { kind: kind.toLowerCase(), event: audit.event } };
  if (ctx.mode === "demo") {
    if (!demo().targets.get(kind)?.enabled) return { ok: false, code: "NOT_CONFIGURED" };
    await writeAudit(ctx, { ...base, result: "SUCCESS" });
    return { ok: true };
  }
  const row = await prisma.webhookTarget.findUnique({ where: { userId_kind: { userId: ctx.userId, kind } } });
  if (!row?.enabled) return { ok: false, code: "NOT_CONFIGURED" };
  let code: string | null = null;
  let url = "";
  try {
    url = decrypt(row.urlEnc, urlContext(ctx.userId, kind));
  } catch {
    code = "UNREADABLE_URL";
  }
  if (!code) {
    try {
      await postWebhook(kind, url, message);
    } catch (err) {
      code = err instanceof WebhookDeliveryError ? err.code : "NETWORK";
    }
  }
  await writeAudit(ctx, code ? { ...base, result: "FAILURE", errorCode: code } : { ...base, result: "SUCCESS" });
  return code ? { ok: false, code } : { ok: true };
}

/**
 * Sends one channel's events at most once each: the event's dedupe key is claimed in the idempotency store
 * first (shared by concurrent reads, the poller and replicas). At most MAX_SENDS_PER_TARGET messages per
 * observation, then one digest; a 429 stops the burst for that target.
 */
async function deliverChannel(ctx: UserContext, viewer: string, channel: "slack" | "teams", events: DerivedEvent[]): Promise<void> {
  const claimed: Array<{ e: DerivedEvent; key: string }> = [];
  for (const e of events) {
    const key = `notify:${channel}:${e.dedupeKey}`;
    const claim = await beginIdempotent(ctx, key, "notification", requestHash(key));
    if (claim.status === "new") claimed.push({ e, key });
  }
  let sent = 0;
  let throttled = false;
  for (const { e } of claimed.slice(0, MAX_SENDS_PER_TARGET)) {
    const res = await deliver(ctx, viewer, CHANNEL_KIND[channel], e, { action: `notification.${channel}`, target: e.prId, event: e.event });
    if (!res.ok && res.code === "HTTP_429") {
      throttled = true;
      break;
    }
    sent++;
  }
  const rest = claimed.length - sent;
  if (rest > 0 && !throttled)
    await deliver(ctx, viewer, CHANNEL_KIND[channel], { title: `BranchOps: ${rest} more notification${rest === 1 ? "" : "s"}, see the notification centre`, url: null }, { action: `notification.${channel}`, target: "digest" });
  // Every claimed event counts as handled (sent, summarised or dropped on 429), so it is never re-sent.
  for (const { key } of claimed) await completeIdempotent(ctx, key, true);
}

async function enabledTargets(ctx: UserContext): Promise<Set<WebhookKind>> {
  if (ctx.mode === "demo") return new Set([...demo().targets].filter(([, t]) => t.enabled).map(([k]) => k));
  const rows = await prisma.webhookTarget.findMany({ where: { userId: ctx.userId, enabled: true }, select: { kind: true } });
  return new Set(rows.map((r) => r.kind));
}

async function store(ctx: UserContext, events: DerivedEvent[]): Promise<void> {
  if (events.length === 0) return;
  if (ctx.mode === "demo") {
    const state = demo();
    const now = new Date().toISOString();
    for (const e of events) {
      if (state.items.some((n) => n.dedupeKey === e.dedupeKey)) continue;
      state.items.unshift({ id: `demo-n-${crypto.randomUUID()}`, event: e.event, prId: e.prId, title: e.title, url: e.url, read: false, createdAt: now, dedupeKey: e.dedupeKey });
    }
    state.items.length = Math.min(state.items.length, DEMO_MAX);
    return;
  }
  await prisma.notification.createMany({
    data: events.map((e) => ({ userId: ctx.userId, event: e.event, prKey: e.prId, title: e.title, url: e.url, dedupeKey: e.dedupeKey })),
    skipDuplicates: true,
  });
}

/**
 * Compares the user's PRs with the previous observation and records/delivers notifications for every
 * transition (§10). Called on every working-set read (dashboard and polling job).
 * Live mode stays silent on the first observation after a restart (no baseline); demo mode seeds the
 * notification centre from the current state on its first observation.
 */
export async function recordObservation(ctx: UserContext, viewer: string, prs: PullRequest[], staleDays: number, now = new Date()): Promise<number> {
  const owner = ctx.mode === "github" ? ctx.userId : "demo";
  const prev = snapshots().get(owner) ?? (ctx.mode === "demo" ? new Map() : null);
  const { events, next } = deriveEvents(prev, prs, viewer, now, staleDays);
  snapshots().set(owner, next);
  if (events.length === 0) return 0;

  const [prefs, targets] = await Promise.all([getPrefs(ctx), enabledTargets(ctx)]);
  const routed = events.map((e) => ({ e, channels: routeEvent(e.event, prefs, targets) }));
  await store(ctx, routed.filter((r) => r.channels.includes("inApp")).map((r) => r.e));
  // Webhooks after the in-app write, in the background: one target being slow or down must not delay the dashboard.
  for (const channel of ["slack", "teams"] as const) {
    const batch = routed.filter((r) => r.channels.includes(channel)).map((r) => r.e);
    if (batch.length > 0) void deliverChannel(ctx, viewer, channel, batch).catch(() => undefined);
  }
  return events.length;
}

/** Forgets the baseline of one owner (tests, sign-out). */
export function resetObservation(owner: string): void {
  snapshots().delete(owner);
}
