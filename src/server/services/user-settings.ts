import "server-only";
import { NotFoundError } from "@/lib/data-source/types";
import { DEFAULT_SCORING_RULES } from "@/lib/scoring/score";
import { DEFAULT_FILTERS, filterStateSchema, type FilterState } from "@/lib/validation/filters";
import { scoringRulesSchema } from "@/lib/validation/scoring";
import { prisma } from "@/server/db/prisma";
import type { UserContext } from "@/server/services/pr-pipeline";
import { Prisma } from "@/generated/prisma/client";
import type { SavedView, ScoringRules } from "@/types/settings";

// Saved views and scoring rules are per user: Postgres in live mode, process memory in demo mode
// (same pattern as the audit log, ADR-022). Every query is scoped by the caller's userId.

export const MAX_SAVED_VIEWS = 50;

export class SettingsConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SettingsConflictError";
  }
}

// shortcut: demo settings are shared by all demo visitors, like the demo store (ADR-008).
const g = globalThis as unknown as { __prccDemoViews?: SavedView[]; __prccDemoScoring?: ScoringRules };
const demoViews = () => (g.__prccDemoViews ??= []);

const parseFilters = (raw: unknown): FilterState => {
  const parsed = filterStateSchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_FILTERS;
};

/** Stored rules merged over the defaults, so new factors get a default value and bad rows cannot break scoring. */
const parseRules = (raw: unknown): ScoringRules => {
  const parsed = scoringRulesSchema.partial().safeParse(raw);
  return { ...DEFAULT_SCORING_RULES, ...(parsed.success ? parsed.data : {}) };
};

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
const sameName = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

export async function listSavedViews(ctx: UserContext): Promise<SavedView[]> {
  if (ctx.mode === "demo") return demoViews().map((v) => ({ ...v }));
  const rows = await prisma.savedView.findMany({ where: { userId: ctx.userId }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
  return rows.map((r) => ({ id: r.id, name: r.name, filters: parseFilters(r.filters) }));
}

/** Creates a view, or replaces the filters of the caller's view with the same name. */
export async function saveView(ctx: UserContext, name: string, filters: FilterState): Promise<SavedView> {
  if (ctx.mode === "demo") {
    const views = demoViews();
    const existing = views.find((v) => sameName(v.name, name));
    if (existing) return { ...Object.assign(existing, { filters }) };
    if (views.length >= MAX_SAVED_VIEWS) throw new SettingsConflictError(`At most ${MAX_SAVED_VIEWS} saved views`);
    const view = { id: `demo-view-${crypto.randomUUID()}`, name, filters };
    views.push(view);
    return view;
  }
  const existing = await prisma.savedView.findFirst({ where: { userId: ctx.userId, name: { equals: name, mode: "insensitive" } } });
  if (existing) {
    const row = await prisma.savedView.update({ where: { id: existing.id }, data: { filters } });
    return { id: row.id, name: row.name, filters };
  }
  const count = await prisma.savedView.count({ where: { userId: ctx.userId } });
  if (count >= MAX_SAVED_VIEWS) throw new SettingsConflictError(`At most ${MAX_SAVED_VIEWS} saved views`);
  try {
    const row = await prisma.savedView.create({ data: { userId: ctx.userId, name, filters, position: count } });
    return { id: row.id, name: row.name, filters };
  } catch (err) {
    if (isUniqueViolation(err)) throw new SettingsConflictError(`A view named “${name}” already exists`);
    throw err;
  }
}

export async function renameView(ctx: UserContext, id: string, name: string): Promise<SavedView> {
  if (ctx.mode === "demo") {
    const view = demoViews().find((v) => v.id === id);
    if (!view) throw new NotFoundError("Saved view");
    if (demoViews().some((v) => v.id !== id && sameName(v.name, name))) throw new SettingsConflictError(`A view named “${name}” already exists`);
    view.name = name;
    return { ...view };
  }
  const clash = await prisma.savedView.findFirst({ where: { userId: ctx.userId, id: { not: id }, name: { equals: name, mode: "insensitive" } } });
  if (clash) throw new SettingsConflictError(`A view named “${name}” already exists`);
  try {
    // Data isolation: updateMany scoped by userId; another user's id matches nothing.
    const { count } = await prisma.savedView.updateMany({ where: { id, userId: ctx.userId }, data: { name } });
    if (count === 0) throw new NotFoundError("Saved view");
  } catch (err) {
    if (isUniqueViolation(err)) throw new SettingsConflictError(`A view named “${name}” already exists`);
    throw err;
  }
  const row = await prisma.savedView.findFirstOrThrow({ where: { id, userId: ctx.userId } });
  return { id: row.id, name: row.name, filters: parseFilters(row.filters) };
}

export async function updateViewFilters(ctx: UserContext, id: string, filters: FilterState): Promise<SavedView> {
  if (ctx.mode === "demo") {
    const view = demoViews().find((v) => v.id === id);
    if (!view) throw new NotFoundError("Saved view");
    view.filters = filters;
    return { ...view };
  }
  const { count } = await prisma.savedView.updateMany({ where: { id, userId: ctx.userId }, data: { filters } });
  if (count === 0) throw new NotFoundError("Saved view");
  const row = await prisma.savedView.findFirstOrThrow({ where: { id, userId: ctx.userId } });
  return { id: row.id, name: row.name, filters };
}

export async function deleteView(ctx: UserContext, id: string): Promise<void> {
  if (ctx.mode === "demo") {
    const views = demoViews();
    const i = views.findIndex((v) => v.id === id);
    if (i < 0) throw new NotFoundError("Saved view");
    views.splice(i, 1);
    return;
  }
  const { count } = await prisma.savedView.deleteMany({ where: { id, userId: ctx.userId } });
  if (count === 0) throw new NotFoundError("Saved view");
}

export async function getScoringRules(ctx: UserContext): Promise<ScoringRules> {
  if (ctx.mode === "demo") return g.__prccDemoScoring ?? DEFAULT_SCORING_RULES;
  const row = await prisma.scoringConfig.findUnique({ where: { userId: ctx.userId } });
  return parseRules(row?.rules);
}

export async function setScoringRules(ctx: UserContext, rules: ScoringRules): Promise<ScoringRules> {
  if (ctx.mode === "demo") {
    g.__prccDemoScoring = rules;
    return rules;
  }
  const json = rules as unknown as Prisma.InputJsonValue;
  await prisma.scoringConfig.upsert({ where: { userId: ctx.userId }, create: { userId: ctx.userId, rules: json }, update: { rules: json } });
  return rules;
}
