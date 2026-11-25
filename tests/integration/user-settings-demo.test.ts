import { beforeEach, describe, expect, it } from "vitest";
import { NotFoundError } from "@/lib/data-source/types";
import { DEFAULT_SCORING_RULES } from "@/lib/scoring/score";
import { DEFAULT_FILTERS } from "@/lib/validation/filters";
import type { UserContext } from "@/server/services/pr-pipeline";
import { deleteView, getScoringRules, listSavedViews, renameView, saveView, setScoringRules, SettingsConflictError, updateViewFilters } from "@/server/services/user-settings";

const ctx = { mode: "demo" } as UserContext;
const g = globalThis as Record<string, unknown>;
const mine = { ...DEFAULT_FILTERS, q: "mine" };

beforeEach(() => {
  delete g.__prccDemoViews;
  delete g.__prccDemoScoring;
});

describe("saved views (demo)", () => {
  it("creates, and a same-name save (case-insensitive) replaces the filters", async () => {
    const v = await saveView(ctx, "Mine", DEFAULT_FILTERS);
    expect(v).toMatchObject({ name: "Mine", filters: DEFAULT_FILTERS });
    const again = await saveView(ctx, "MINE", mine);
    expect(again.id).toBe(v.id);
    expect(await listSavedViews(ctx)).toEqual([{ id: v.id, name: "Mine", filters: mine }]);
  });

  it("renames, refusing a clash with another view", async () => {
    const a = await saveView(ctx, "A", DEFAULT_FILTERS);
    await saveView(ctx, "B", DEFAULT_FILTERS);
    await expect(renameView(ctx, a.id, "b")).rejects.toBeInstanceOf(SettingsConflictError);
    expect((await renameView(ctx, a.id, "a")).name).toBe("a"); // own name, different case
    expect((await renameView(ctx, a.id, "C")).name).toBe("C");
  });

  it("throws NotFoundError for unknown ids", async () => {
    await expect(renameView(ctx, "nope", "x")).rejects.toBeInstanceOf(NotFoundError);
    await expect(updateViewFilters(ctx, "nope", mine)).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteView(ctx, "nope")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("updates filters and deletes", async () => {
    const v = await saveView(ctx, "A", DEFAULT_FILTERS);
    expect((await updateViewFilters(ctx, v.id, mine)).filters).toEqual(mine);
    await deleteView(ctx, v.id);
    expect(await listSavedViews(ctx)).toEqual([]);
  });
});

describe("scoring rules (demo)", () => {
  it("defaults, then round-trips", async () => {
    expect(await getScoringRules(ctx)).toEqual(DEFAULT_SCORING_RULES);
    const rules = { ...DEFAULT_SCORING_RULES, ciFailing: 40, staleDays: 7 };
    await setScoringRules(ctx, rules);
    expect(await getScoringRules(ctx)).toEqual(rules);
  });
});
