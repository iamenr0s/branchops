import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotFoundError } from "@/lib/data-source/types";
import { GitHubError } from "@/lib/github/errors";
import { WebhookDeliveryError } from "@/lib/notifications/deliver";
import { DEFAULT_SCORING_RULES } from "@/lib/scoring/score";
import { DEFAULT_FILTERS } from "@/lib/validation/filters";
import { rediscoverRepositories, updateRepositorySettings } from "@/server/actions/repositories";
import {
  deleteViewAction, markNotificationsReadAction, removeWebhookAction, renameViewAction, resetScoringRulesAction, saveViewAction,
  saveWebhookAction, sendTestWebhookAction, setNotificationPrefAction, setWebhookEnabledAction, updateScoringRulesAction,
  updateViewFiltersAction,
} from "@/server/actions/user-settings";
import { getScoringRules, listSavedViews, MAX_SAVED_VIEWS } from "@/server/services/user-settings";
import type { UserContext } from "@/server/services/pr-pipeline";
import type { createMemoryPrisma } from "../fixtures/memory-prisma";

const state = vi.hoisted(() => {
  process.env.ENCRYPTION_KEYS = `test:${Buffer.alloc(32, 3).toString("base64")}`;
  return {
    db: null as unknown as ReturnType<typeof createMemoryPrisma>,
    ctx: { mode: "github", userId: "alice" } as { mode: string; userId?: string },
    post: vi.fn(),
    revalidatePath: vi.fn(),
    source: {
      mode: "github" as "github" | "demo",
      getViewer: async () => ({ login: "alice" }),
      discoverRepositories: vi.fn(),
      updateRepositorySettings: vi.fn(),
    },
  };
});
vi.mock("@/server/db/prisma", async () => {
  const { createMemoryPrisma: create, SERVICE_MODELS } = await import("../fixtures/memory-prisma");
  state.db = create(SERVICE_MODELS);
  return { prisma: state.db };
});
vi.mock("@/server/context", () => ({ getRequestContext: async () => state.ctx }));
vi.mock("@/lib/data-source/factory", () => ({ getDataSource: async () => state.source }));
vi.mock("next/cache", () => ({ revalidatePath: state.revalidatePath }));
vi.mock("@/lib/notifications/deliver", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/notifications/deliver")>()),
  postWebhook: state.post,
}));

const alice = { mode: "github", userId: "alice" } as UserContext;
const bob = { mode: "github", userId: "bob" } as UserContext;
const SLACK_URL = "https://hooks.slack.com/services/T000/B000/SECRETTOKEN";
const audit = () => state.db.auditLog!.rows;
const actions = () => audit().map((e) => `${e.action}:${e.result}`);
const filters = (q: string) => ({ ...DEFAULT_FILTERS, q });

beforeEach(() => {
  state.db.reset();
  state.ctx = { mode: "github", userId: "alice" };
  state.source.mode = "github";
  vi.clearAllMocks();
});

describe("settings actions refuse bad input and anonymous callers", () => {
  it.each([
    ["saveViewAction", () => saveViewAction({ name: "", filters: DEFAULT_FILTERS }), "Name the view"],
    ["saveWebhookAction", () => saveWebhookAction({ kind: "SLACK", url: "https://evil.example/hook" }), "Use an https incoming-webhook URL"],
    ["markNotificationsReadAction", () => markNotificationsReadAction({ ids: "all" }), ""],
    ["sendTestWebhookAction", () => sendTestWebhookAction({ kind: "EMAIL" }), ""],
    ["updateRepositorySettings", () => updateRepositorySettings({ repoId: "acme/web", patch: {} }), "Nothing to update"],
  ])("%s rejects invalid input", async (_name, run, message) => {
    const res = await run();
    expect(res).toMatchObject({ ok: false, error: expect.stringContaining(message) });
    expect(audit()).toEqual([]);
  });

  it.each([
    ["saveViewAction", () => saveViewAction({ name: "Mine", filters: DEFAULT_FILTERS })],
    ["markNotificationsReadAction", () => markNotificationsReadAction({})],
    ["sendTestWebhookAction", () => sendTestWebhookAction({ kind: "SLACK" })],
    ["updateRepositorySettings", () => updateRepositorySettings({ repoId: "acme/web", patch: { favourite: true } })],
    ["rediscoverRepositories", () => rediscoverRepositories()],
  ])("%s needs a signed-in user", async (_name, run) => {
    state.ctx = { mode: "anonymous" };
    expect(await run()).toEqual({ ok: false, error: "Sign in required" });
  });
});

describe("saved views (live)", () => {
  it("saves, replaces by name case-insensitively, renames, updates and deletes, all audited", async () => {
    const saved = await saveViewAction({ name: "Mine", filters: filters("a") });
    expect(saved).toMatchObject({ ok: true, simulated: false, data: { name: "Mine", filters: { q: "a" } } });
    const id = (saved as { data: { id: string } }).data.id;

    expect(await saveViewAction({ name: "MINE", filters: filters("b") })).toMatchObject({ ok: true, data: { id, name: "Mine" } });
    expect(await listSavedViews(alice)).toHaveLength(1);

    expect(await renameViewAction({ id, name: "Ours" })).toMatchObject({ ok: true, data: { id, name: "Ours", filters: { q: "b" } } });
    expect(await updateViewFiltersAction({ id, filters: filters("c") })).toMatchObject({ ok: true, data: { filters: { q: "c" } } });
    expect(await deleteViewAction({ id })).toEqual({ ok: true, data: null, simulated: false });
    expect(await listSavedViews(alice)).toEqual([]);
    expect(actions()).toEqual(["view.save:SUCCESS", "view.save:SUCCESS", "view.rename:SUCCESS", "view.update:SUCCESS", "view.delete:SUCCESS"]);
    expect(JSON.stringify(audit())).not.toContain('"q"'); // filter contents are never audited
  });

  it("lists views in their saved order and falls back to default filters for a corrupt row", async () => {
    await saveViewAction({ name: "First", filters: filters("1") });
    await saveViewAction({ name: "Second", filters: filters("2") });
    state.db.savedView!.rows[1]!.filters = { q: 42, view: "no-such-view" };
    const views = await listSavedViews(alice);
    expect(views.map((v) => v.name)).toEqual(["First", "Second"]);
    expect(views[1]!.filters).toEqual(DEFAULT_FILTERS);
  });

  it("refuses a rename onto another view's name", async () => {
    await saveViewAction({ name: "One", filters: DEFAULT_FILTERS });
    const two = (await saveViewAction({ name: "Two", filters: DEFAULT_FILTERS })) as { data: { id: string } };
    expect(await renameViewAction({ id: two.data.id, name: "one" })).toEqual({ ok: false, error: "A view named “one” already exists" });
    expect(actions().at(-1)).toBe("view.rename:FAILURE");
  });

  it("caps the number of views", async () => {
    for (let i = 0; i < MAX_SAVED_VIEWS; i++) await saveViewAction({ name: `View ${i}`, filters: DEFAULT_FILTERS });
    expect(await saveViewAction({ name: "One too many", filters: DEFAULT_FILTERS })).toEqual({ ok: false, error: `At most ${MAX_SAVED_VIEWS} saved views` });
  });

  it("never touches another user's view", async () => {
    const mine = (await saveViewAction({ name: "Mine", filters: DEFAULT_FILTERS })) as { data: { id: string } };
    state.ctx = { mode: "github", userId: "bob" };
    const notFound = { ok: false, error: "Saved view was not found or is not accessible" };
    expect(await renameViewAction({ id: mine.data.id, name: "Stolen" })).toEqual(notFound);
    expect(await updateViewFiltersAction({ id: mine.data.id, filters: filters("x") })).toEqual(notFound);
    expect(await deleteViewAction({ id: mine.data.id })).toEqual(notFound);
    expect(await listSavedViews(bob)).toEqual([]);
    expect((await listSavedViews(alice))[0]).toMatchObject({ name: "Mine", filters: DEFAULT_FILTERS });
  });

  it("turns a concurrent duplicate create into a conflict, and hides other database errors", async () => {
    const { Prisma } = await import("@/generated/prisma/client");
    vi.spyOn(state.db.savedView!, "create").mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" }));
    expect(await saveViewAction({ name: "Race", filters: DEFAULT_FILTERS })).toEqual({ ok: false, error: "A view named “Race” already exists" });
    vi.spyOn(state.db.savedView!, "create").mockRejectedValueOnce(new Error("connection reset: secret details"));
    expect(await saveViewAction({ name: "Down", filters: DEFAULT_FILTERS })).toEqual({ ok: false, error: "The change could not be saved." });
  });

  it("audits a thrown non-Error as UNKNOWN and shows the generic message", async () => {
    vi.spyOn(state.db.savedView!, "create").mockRejectedValueOnce("socket closed");
    expect(await saveViewAction({ name: "Mine", filters: DEFAULT_FILTERS })).toEqual({ ok: false, error: "The change could not be saved." });
    expect(audit()).toEqual([expect.objectContaining({ action: "view.save", result: "FAILURE", errorCode: "UNKNOWN" })]);
  });

  it("turns a rename that races another into a conflict", async () => {
    const view = (await saveViewAction({ name: "Mine", filters: DEFAULT_FILTERS })) as { data: { id: string } };
    const { Prisma } = await import("@/generated/prisma/client");
    vi.spyOn(state.db.savedView!, "updateMany").mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" }));
    expect(await renameViewAction({ id: view.data.id, name: "Taken" })).toEqual({ ok: false, error: "A view named “Taken” already exists" });
    expect((await listSavedViews(alice))[0]).toMatchObject({ name: "Mine" });
  });
});

describe("scoring rules (live)", () => {
  it("stores the rules per user and resets them to the defaults", async () => {
    const rules = { ...DEFAULT_SCORING_RULES, staleDays: 30 };
    expect(await updateScoringRulesAction(rules)).toEqual({ ok: true, data: rules, simulated: false });
    expect(await getScoringRules(alice)).toEqual(rules);
    expect(await getScoringRules(bob)).toEqual(DEFAULT_SCORING_RULES);
    expect(await resetScoringRulesAction()).toMatchObject({ ok: true, data: DEFAULT_SCORING_RULES });
    expect(await getScoringRules(alice)).toEqual(DEFAULT_SCORING_RULES);
    expect(actions()).toEqual(["scoring.update:SUCCESS", "scoring.reset:SUCCESS"]);
  });

  it("merges a partial or corrupt stored row over the defaults", async () => {
    state.db.scoringConfig!.rows.push({ id: "s1", userId: "alice", rules: { staleDays: 21, weights: "broken" } });
    const rules = await getScoringRules(alice);
    expect(rules).toEqual(DEFAULT_SCORING_RULES); // a bad field rejects the partial parse: nothing unsafe gets through
  });
});

describe("notification settings actions (live)", () => {
  it("sets a preference and audits the channel without the event payload", async () => {
    const res = await setNotificationPrefAction({ event: "APPROVED", channel: "slack", enabled: true });
    expect(res).toMatchObject({ ok: true, data: { APPROVED: { inApp: true, slack: true, teams: false } } });
    expect(audit()[0]).toMatchObject({ action: "notifications.preference", target: "APPROVED", metadata: { channel: "slack", enabled: true } });
  });

  it("marks notifications read without an audit entry", async () => {
    expect(await markNotificationsReadAction({ ids: ["n1"] })).toEqual({ ok: true, data: null, simulated: false });
    expect(audit()).toEqual([]);
  });

  it("saves, toggles and removes a webhook without ever auditing its URL", async () => {
    expect(await saveWebhookAction({ kind: "SLACK", url: SLACK_URL })).toEqual({ ok: true, data: null, simulated: false });
    expect(await setWebhookEnabledAction({ kind: "SLACK", enabled: false })).toEqual({ ok: true, data: null, simulated: false });
    expect(await removeWebhookAction({ kind: "SLACK" })).toEqual({ ok: true, data: null, simulated: false });
    expect(await setWebhookEnabledAction({ kind: "SLACK", enabled: true })).toEqual({ ok: false, error: "Webhook was not found or is not accessible" });
    expect(actions()).toEqual([
      "notifications.webhook.save:SUCCESS",
      "notifications.webhook.enable:SUCCESS",
      "notifications.webhook.remove:SUCCESS",
      "notifications.webhook.enable:FAILURE",
    ]);
    expect(JSON.stringify(audit())).not.toContain("SECRETTOKEN");
    expect(state.revalidatePath).toHaveBeenCalledWith("/settings/notifications");
  });

  it.each([
    [null, { ok: true, data: null, simulated: false }],
    [new WebhookDeliveryError("HTTP_404"), { ok: false, error: "The webhook rejected the message (HTTP 404)." }],
    [new WebhookDeliveryError("URL_NOT_ALLOWED"), { ok: false, error: "The stored URL is no longer allowed. Save it again." }],
    [new Error("ECONNREFUSED"), { ok: false, error: "The webhook could not be reached." }],
  ])("sends a test message and explains a failure (%s)", async (err, expected) => {
    await saveWebhookAction({ kind: "SLACK", url: SLACK_URL });
    if (err) state.post.mockRejectedValueOnce(err);
    expect(await sendTestWebhookAction({ kind: "SLACK" })).toEqual(expected);
  });

  it("asks to save the webhook before testing it", async () => {
    expect(await sendTestWebhookAction({ kind: "TEAMS" })).toEqual({ ok: false, error: "Save and enable the webhook first." });
  });
});

describe("repository actions", () => {
  const repo = { id: "acme/web", favourite: true };

  it("updates settings through the data source, audits and revalidates", async () => {
    state.source.updateRepositorySettings.mockResolvedValueOnce(repo);
    expect(await updateRepositorySettings({ repoId: "acme/web", patch: { favourite: true, group: "" } })).toEqual({ ok: true, data: repo, simulated: false });
    expect(state.source.updateRepositorySettings).toHaveBeenCalledWith("acme/web", { favourite: true, group: null });
    expect(audit()[0]).toMatchObject({ action: "repository.settings.update", target: "acme/web", result: "SUCCESS" });
    expect(state.revalidatePath).toHaveBeenCalledWith("/settings/repositories");
  });

  it.each([
    [new GitHubError("FORBIDDEN", 403, "token ghu_secret"), "FORBIDDEN"],
    [new NotFoundError("Repository"), "NOT_FOUND"],
    [new Error("boom"), "UNKNOWN"],
  ])("audits a failed update with its code and shows only a safe message (%s)", async (err, code) => {
    state.source.updateRepositorySettings.mockRejectedValueOnce(err);
    const res = await updateRepositorySettings({ repoId: "acme/web", patch: { included: false } });
    expect(res).toMatchObject({ ok: false });
    expect((res as { error: string }).error).not.toContain("ghu_secret");
    expect(audit()[0]).toMatchObject({ result: "FAILURE", errorCode: code });
  });

  it("rediscovers repositories, labelled simulated in demo mode", async () => {
    state.source.mode = "demo";
    state.source.discoverRepositories.mockResolvedValueOnce(12);
    expect(await rediscoverRepositories()).toEqual({ ok: true, data: { repositories: 12 }, simulated: true });
    expect(state.revalidatePath).toHaveBeenCalledWith("/settings", "layout");
  });

  it("audits a rediscovery that failed outside GitHub as UNKNOWN", async () => {
    state.source.discoverRepositories.mockRejectedValueOnce(new Error("connection reset: secret details"));
    const res = await rediscoverRepositories();
    expect(res).toMatchObject({ ok: false, error: expect.any(String) });
    expect(JSON.stringify(res)).not.toContain("secret details");
    expect(audit()[0]).toMatchObject({ action: "repository.discover", result: "FAILURE", errorCode: "UNKNOWN" });
  });

  it("reports a failed rediscovery", async () => {
    state.source.discoverRepositories.mockRejectedValueOnce(new GitHubError("RATE_LIMITED", 429));
    expect(await rediscoverRepositories()).toMatchObject({ ok: false, error: expect.any(String) });
    expect(audit()[0]).toMatchObject({ action: "repository.discover", result: "FAILURE", errorCode: "RATE_LIMITED" });
  });
});
