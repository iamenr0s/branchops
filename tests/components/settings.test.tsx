import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationSettings } from "@/components/settings/notification-settings";
import { RediscoverButton } from "@/components/settings/rediscover-button";
import { RepositorySettings } from "@/components/settings/repository-settings";
import { ScoringSettings } from "@/components/settings/scoring-settings";
import { SavedViewsSettings } from "@/components/views/saved-views-settings";
import { DEFAULT_SCORING_RULES } from "@/lib/scoring/score";
import { DEFAULT_FILTERS } from "@/lib/validation/filters";
import type { Repository } from "@/types/pr";
import { NOTIFICATION_EVENTS, type NotificationPrefs, type SavedView, type WebhookTargetView } from "@/types/settings";
import { router } from "./fake-router";
import { renderWithClient } from "./render";

const mocks = vi.hoisted(() => ({
  updateRepo: vi.fn(),
  rediscover: vi.fn(),
  updateScoring: vi.fn(),
  resetScoring: vi.fn(),
  setPref: vi.fn(),
  saveWebhook: vi.fn(),
  setWebhookEnabled: vi.fn(),
  sendTest: vi.fn(),
  removeWebhook: vi.fn(),
  renameView: vi.fn(),
  deleteView: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("next/navigation", async () => (await import("./fake-router")).navigationMock);
vi.mock("sonner", () => ({ toast: mocks.toast }));
vi.mock("@/server/actions/repositories", () => ({ updateRepositorySettings: mocks.updateRepo, rediscoverRepositories: mocks.rediscover }));
vi.mock("@/server/actions/user-settings", () => ({
  updateScoringRulesAction: mocks.updateScoring,
  resetScoringRulesAction: mocks.resetScoring,
  setNotificationPrefAction: mocks.setPref,
  saveWebhookAction: mocks.saveWebhook,
  setWebhookEnabledAction: mocks.setWebhookEnabled,
  sendTestWebhookAction: mocks.sendTest,
  removeWebhookAction: mocks.removeWebhook,
  renameViewAction: mocks.renameView,
  deleteViewAction: mocks.deleteView,
}));

beforeEach(() => vi.clearAllMocks());

const repo = (name: string, extra: Partial<Repository> = {}): Repository =>
  ({ id: `id-${name}`, fullName: `acme/${name}`, owner: "acme", name, isPrivate: false, included: true, favourite: false, importance: 1, group: null, ...extra }) as Repository;

/** A server action that resolves only when the test says so, to observe the optimistic state in between. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe("RepositorySettings", () => {
  const repos = [repo("web", { group: "Frontend", isPrivate: true }), repo("api"), repo("docs", { group: "Frontend", included: false }), repo("infra", { group: "Backend" })];

  it("groups repositories alphabetically with ungrouped last, and filters them", async () => {
    const { user } = renderWithClient(<RepositorySettings repositories={repos} simulated />);
    expect(screen.getAllByRole("region").map((s) => s.getAttribute("aria-label"))).toEqual(["Backend", "Frontend", "Ungrouped"]);
    expect(screen.getByText(/3 of 4 included · changes are simulated/)).toBeInTheDocument();
    expect(screen.getByLabelText("Private")).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Filter repositories" }), "inf");
    expect(screen.getAllByRole("region").map((s) => s.getAttribute("aria-label"))).toEqual(["Backend"]);
    await user.type(screen.getByRole("textbox", { name: "Filter repositories" }), "zzz");
    expect(screen.getByText("No repositories match “infzzz”.")).toBeInTheDocument();
  });

  it("applies a change at once, keeps the server's result, and refreshes the dashboard", async () => {
    const reply = deferred<unknown>();
    mocks.updateRepo.mockReturnValue(reply.promise);
    const { user } = renderWithClient(<RepositorySettings repositories={repos} simulated />);
    await user.click(screen.getByRole("button", { name: "Add acme/api to favourites" }));
    expect(screen.getByRole("button", { name: "Remove acme/api from favourites" })).toHaveAttribute("aria-pressed", "true");
    expect(mocks.updateRepo).toHaveBeenCalledWith({ repoId: "id-api", patch: { favourite: true } });
    reply.resolve({ ok: true, simulated: true, data: repo("api", { favourite: true, importance: 3 }) });
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(mocks.toast.success).toHaveBeenCalledWith("acme/api updated", { description: "Simulated: demo data only." });
    expect(screen.getByRole("combobox", { name: "Importance for acme/api" })).toHaveTextContent("3");
  });

  it("rolls the change back and says why when saving fails", async () => {
    mocks.updateRepo.mockResolvedValue({ ok: false, error: "Repository not found" });
    const { user } = renderWithClient(<RepositorySettings repositories={repos} simulated={false} />);
    await user.click(screen.getByRole("switch", { name: "Include acme/web" }));
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("Repository settings not saved", { description: "Repository not found" }));
    expect(screen.getByRole("switch", { name: "Include acme/web" })).toBeChecked();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("saves a group on blur only when it changed, and clears it when emptied", async () => {
    mocks.updateRepo.mockImplementation(async ({ patch }) => ({ ok: true, simulated: false, data: repo("web", { ...patch, isPrivate: true }) }));
    const { user } = renderWithClient(<RepositorySettings repositories={repos} simulated={false} />);
    const group = screen.getByRole("combobox", { name: "Group for acme/web" }) // an input with a datalist is a combobox;
    await user.click(group);
    await user.tab();
    expect(mocks.updateRepo).not.toHaveBeenCalled();
    await user.clear(group);
    await user.type(group, "   {Enter}");
    expect(mocks.updateRepo).toHaveBeenCalledWith({ repoId: "id-web", patch: { group: null } });
  });

  it("sets importance from the list", async () => {
    mocks.updateRepo.mockResolvedValue({ ok: true, simulated: false, data: repo("api", { importance: 4 }) });
    const { user } = renderWithClient(<RepositorySettings repositories={repos} simulated={false} />);
    await user.click(screen.getByRole("combobox", { name: "Importance for acme/api" }));
    await user.click(await screen.findByRole("option", { name: "4" }));
    expect(mocks.updateRepo).toHaveBeenCalledWith({ repoId: "id-api", patch: { importance: 4 } });
  });

  it("explains how to add repositories when there are none", () => {
    renderWithClient(<RepositorySettings repositories={[]} simulated={false} />);
    expect(screen.getByText("No repositories yet")).toBeInTheDocument();
  });
});

describe("RediscoverButton", () => {
  it("reports how many repositories were found, and refreshes", async () => {
    mocks.rediscover.mockResolvedValue({ ok: true, simulated: true, data: { repositories: 7 } });
    const { user } = renderWithClient(<RediscoverButton />);
    await user.click(screen.getByRole("button", { name: "Rediscover repositories" }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(mocks.toast.success).toHaveBeenCalledWith("Found 7 repositories", { description: "Simulated: demo data only." });
  });

  it("does not label a live discovery as simulated", async () => {
    mocks.rediscover.mockResolvedValue({ ok: true, simulated: false, data: { repositories: 3 } });
    const { user } = renderWithClient(<RediscoverButton />);
    await user.click(screen.getByRole("button", { name: "Rediscover repositories" }));
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Found 3 repositories", { description: undefined }));
  });

  it("reports a failure", async () => {
    mocks.rediscover.mockResolvedValue({ ok: false, error: "GitHub App is not configured" });
    const { user } = renderWithClient(<RediscoverButton />);
    await user.click(screen.getByRole("button", { name: "Rediscover repositories" }));
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("Repository discovery failed", { description: "GitHub App is not configured" }));
    expect(router.refresh).not.toHaveBeenCalled();
  });
});

describe("ScoringSettings", () => {
  it("saves edited rules as numbers and shows what the server stored", async () => {
    mocks.updateScoring.mockImplementation(async (rules) => ({ ok: true, simulated: true, data: { ...rules, ciFailing: 99 } }));
    const { user } = renderWithClient(<ScoringSettings initial={DEFAULT_SCORING_RULES} simulated />);
    const field = screen.getByRole("spinbutton", { name: "CI failing" });
    expect(field).toHaveAccessibleDescription("At least one check failed.");
    await user.clear(field);
    await user.type(field, "42");
    await user.click(screen.getByRole("button", { name: "Save rules" }));
    await waitFor(() => expect(mocks.updateScoring).toHaveBeenCalledWith({ ...DEFAULT_SCORING_RULES, ciFailing: 42 }));
    await waitFor(() => expect(field).toHaveValue(99));
    expect(mocks.toast.success).toHaveBeenCalledWith("Prioritisation rules saved", { description: "Simulated: saved in the demo only." });
    expect(router.refresh).toHaveBeenCalled();
  });

  it("does not submit with an empty field", async () => {
    const { user } = renderWithClient(<ScoringSettings initial={DEFAULT_SCORING_RULES} simulated={false} />);
    await user.clear(screen.getByRole("spinbutton", { name: "Draft" }));
    await user.click(screen.getByRole("button", { name: "Save rules" }));
    expect(mocks.updateScoring).not.toHaveBeenCalled();
  });

  it("keeps the edits and explains when saving is refused", async () => {
    mocks.updateScoring.mockResolvedValue({ ok: false, error: "Age cap must be at most 365" });
    const { user } = renderWithClient(<ScoringSettings initial={DEFAULT_SCORING_RULES} simulated={false} />);
    const cap = screen.getByRole("spinbutton", { name: "Age cap (days)" });
    await user.clear(cap);
    await user.type(cap, "999");
    await user.click(screen.getByRole("button", { name: "Save rules" }));
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("Prioritisation rules not saved", { description: "Age cap must be at most 365" }));
    expect(cap).toHaveValue(999);
  });

  it("resets to defaults only after confirmation", async () => {
    mocks.resetScoring.mockResolvedValue({ ok: true, simulated: false, data: DEFAULT_SCORING_RULES });
    const { user } = renderWithClient(<ScoringSettings initial={{ ...DEFAULT_SCORING_RULES, draft: 50 }} simulated={false} />);
    await user.click(screen.getByRole("button", { name: "Reset to defaults" }));
    const dialog = screen.getByRole("alertdialog", { name: "Reset prioritisation rules?" });
    expect(mocks.resetScoring).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Reset to defaults" }));
    await waitFor(() => expect(screen.getByRole("spinbutton", { name: "Draft" })).toHaveValue(DEFAULT_SCORING_RULES.draft));
    expect(mocks.toast.success).toHaveBeenCalledWith("Prioritisation rules reset to defaults", { description: undefined });
  });
});

describe("NotificationSettings", () => {
  const prefs = () => Object.fromEntries(NOTIFICATION_EVENTS.map((e) => [e, { inApp: true, slack: false, teams: false }])) as NotificationPrefs;
  const targets: WebhookTargetView[] = [
    { kind: "SLACK", configured: true, enabled: true, host: "hooks.slack.com" },
    { kind: "TEAMS", configured: false, enabled: false, host: null },
  ];

  it("turns a channel on for an event, and reverts with an error when that fails", async () => {
    mocks.setPref.mockResolvedValueOnce({ ok: true, simulated: false, data: { ...prefs(), APPROVED: { inApp: true, slack: true, teams: false } } });
    mocks.setPref.mockResolvedValueOnce({ ok: false, error: "Database unavailable" });
    const { user } = renderWithClient(<NotificationSettings initialPrefs={prefs()} targets={targets} simulated={false} />);
    const slack = screen.getByRole("switch", { name: "Approved: Slack" });
    await user.click(slack);
    expect(mocks.setPref).toHaveBeenCalledWith({ event: "APPROVED", channel: "slack", enabled: true });
    await waitFor(() => expect(slack).toBeChecked());

    const stale = screen.getByRole("switch", { name: "Stale: In-app" });
    await user.click(stale);
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("Preference not saved", { description: "Database unavailable" }));
    expect(stale).toBeChecked();
  });

  it("shows each webhook's state without ever showing its URL", () => {
    renderWithClient(<NotificationSettings initialPrefs={prefs()} targets={targets} simulated={false} />);
    const slack = screen.getByRole("region", { name: "Slack" });
    expect(slack).toHaveTextContent("Connected · hooks.slack.com");
    expect(within(slack).getByRole("textbox", { name: "Slack webhook URL" })).toHaveValue("");
    const teams = screen.getByRole("region", { name: "Microsoft Teams" });
    expect(teams).toHaveTextContent("Not connected");
    expect(within(teams).queryByRole("button", { name: "Send test" })).not.toBeInTheDocument();
    expect(screen.getByText("Slack and Teams switches take effect once that webhook is connected below.")).toBeInTheDocument();
  });

  it("connects a webhook and clears the URL field once saved", async () => {
    mocks.saveWebhook.mockResolvedValue({ ok: true, simulated: true, data: null });
    const { user } = renderWithClient(<NotificationSettings initialPrefs={prefs()} targets={targets} simulated />);
    const teams = screen.getByRole("region", { name: "Microsoft Teams" });
    const connect = within(teams).getByRole("button", { name: "Connect" });
    expect(connect).toBeDisabled();
    await user.type(within(teams).getByRole("textbox", { name: "Microsoft Teams webhook URL" }), "https://example.webhook.office.com/x");
    await user.click(connect);
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Microsoft Teams webhook saved", { description: "Simulated: nothing is sent in demo mode." }));
    expect(mocks.saveWebhook).toHaveBeenCalledWith({ kind: "TEAMS", url: "https://example.webhook.office.com/x" });
    expect(within(teams).getByRole("textbox", { name: "Microsoft Teams webhook URL" })).toHaveValue("");
  });

  it("keeps the URL and explains when the webhook is refused", async () => {
    mocks.saveWebhook.mockResolvedValue({ ok: false, error: "Only https://hooks.slack.com URLs are accepted" });
    const { user } = renderWithClient(<NotificationSettings initialPrefs={prefs()} targets={targets} simulated={false} />);
    const slack = screen.getByRole("region", { name: "Slack" });
    await user.type(within(slack).getByRole("textbox", { name: "Slack webhook URL" }), "https://evil.example/x");
    await user.click(within(slack).getByRole("button", { name: "Replace" }));
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("Slack: not completed", { description: "Only https://hooks.slack.com URLs are accepted" }));
    expect(within(slack).getByRole("textbox", { name: "Slack webhook URL" })).toHaveValue("https://evil.example/x");
  });

  it("sends a test, pauses, and disconnects only after confirmation", async () => {
    for (const m of [mocks.sendTest, mocks.setWebhookEnabled, mocks.removeWebhook]) m.mockResolvedValue({ ok: true, simulated: false, data: null });
    const { user } = renderWithClient(<NotificationSettings initialPrefs={prefs()} targets={targets} simulated={false} />);
    const slack = screen.getByRole("region", { name: "Slack" });
    await user.click(within(slack).getByRole("button", { name: "Send test" }));
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Test message sent to Slack", { description: undefined }));
    await user.click(within(slack).getByRole("switch", { name: "Send notifications to Slack" }));
    await waitFor(() => expect(mocks.setWebhookEnabled).toHaveBeenCalledWith({ kind: "SLACK", enabled: false }));
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Slack paused", { description: undefined }));

    await user.click(within(slack).getByRole("button", { name: "Disconnect" }));
    expect(mocks.removeWebhook).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole("alertdialog", { name: "Disconnect Slack?" })).getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(mocks.removeWebhook).toHaveBeenCalledWith({ kind: "SLACK" }));
  });

  it("resumes a paused webhook, names a URL whose host cannot be shown, and drops the hint once both are connected", async () => {
    mocks.setWebhookEnabled.mockResolvedValue({ ok: true, simulated: false, data: null });
    const both: WebhookTargetView[] = [
      { kind: "SLACK", configured: true, enabled: false, host: null },
      { kind: "TEAMS", configured: true, enabled: true, host: "example.webhook.office.com" },
    ];
    const { user } = renderWithClient(<NotificationSettings initialPrefs={prefs()} targets={both} simulated={false} />);
    const slack = screen.getByRole("region", { name: "Slack" });
    expect(slack).toHaveTextContent("Paused · stored URL");
    expect(screen.queryByText(/take effect once that webhook is connected/)).not.toBeInTheDocument();
    await user.click(within(slack).getByRole("switch", { name: "Send notifications to Slack" }));
    await waitFor(() => expect(mocks.setWebhookEnabled).toHaveBeenCalledWith({ kind: "SLACK", enabled: true }));
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Slack resumed", { description: undefined }));
  });

  it("cannot send a test to a paused webhook", () => {
    renderWithClient(<NotificationSettings initialPrefs={prefs()} targets={[{ ...targets[0]!, enabled: false }, targets[1]!]} simulated={false} />);
    const slack = screen.getByRole("region", { name: "Slack" });
    expect(slack).toHaveTextContent("Paused · hooks.slack.com");
    expect(within(slack).getByRole("button", { name: "Send test" })).toBeDisabled();
  });
});

describe("SavedViewsSettings", () => {
  const views: SavedView[] = [
    { id: "v1", name: "Frontend drafts", filters: { ...DEFAULT_FILTERS, view: "drafts", q: "button", repos: ["acme/web"] } },
    { id: "v2", name: "Everything", filters: DEFAULT_FILTERS },
  ];
  let savedViews: SavedView[];
  beforeEach(() => {
    savedViews = views;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ savedViews }), { status: 200 })));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("explains a load failure and lists the views after Try again", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: "GitHub is unavailable" }), { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const { user } = renderWithClient(<SavedViewsSettings />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Saved views could not be loaded");
    expect(alert).toHaveTextContent("GitHub is unavailable");
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ savedViews }), { status: 200 }));
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("list", { name: "Saved views" })).toBeInTheDocument();
  });

  it("lists views with what they show and a link that opens them", async () => {
    renderWithClient(<SavedViewsSettings />);
    const list = await screen.findByRole("list", { name: "Saved views" });
    const [first] = within(list).getAllByRole("listitem");
    expect(first).toHaveTextContent("Drafts · search “button” · 1 filter");
    const href = new URL(within(first!).getByRole("link", { name: "Open" }).getAttribute("href")!, "http://x");
    expect(Object.fromEntries(href.searchParams)).toEqual({ view: "drafts", q: "button", repo: "acme/web", sv: "v1" });
  });

  it("renames on Enter, and puts the old name back when renaming fails", async () => {
    mocks.renameView.mockResolvedValue({ ok: false, error: "A view with that name exists" });
    const { user } = renderWithClient(<SavedViewsSettings />);
    const name = await screen.findByRole("textbox", { name: "Name of saved view Everything" });
    await user.clear(name);
    await user.type(name, "Frontend drafts{Enter}");
    expect(mocks.renameView).toHaveBeenCalledWith({ id: "v2", name: "Frontend drafts" });
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("Saved view not changed", { description: "A view with that name exists" }));
    expect(name).toHaveValue("Everything");
  });

  it("does not rename to a blank name or on Escape", async () => {
    const { user } = renderWithClient(<SavedViewsSettings />);
    const name = await screen.findByRole("textbox", { name: "Name of saved view Everything" });
    await user.clear(name);
    await user.tab();
    expect(name).toHaveValue("Everything");
    await user.type(name, " more{Escape}");
    expect(name).toHaveValue("Everything");
    await user.tab();
    expect(mocks.renameView).not.toHaveBeenCalled();
  });

  it("deletes a view only after confirmation", async () => {
    mocks.deleteView.mockResolvedValue({ ok: true, simulated: true, data: null });
    const { user } = renderWithClient(<SavedViewsSettings />);
    await user.click(await screen.findByRole("button", { name: "Delete saved view Everything" }));
    const dialog = screen.getByRole("alertdialog", { name: "Delete “Everything”?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(mocks.deleteView).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Delete saved view Everything" }));
    await user.click(screen.getByRole("button", { name: "Delete view" }));
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Deleted “Everything”", { description: "Simulated: saved in the demo only." }));
    expect(mocks.deleteView).toHaveBeenCalledWith({ id: "v2" });
  });

  it("counts several filters, and confirms a live rename without a demo note", async () => {
    savedViews = [{ id: "v3", name: "Mine", filters: { ...DEFAULT_FILTERS, repos: ["acme/web"], authors: ["alice"] } }];
    mocks.renameView.mockResolvedValue({ ok: true, simulated: false, data: null });
    const { user } = renderWithClient(<SavedViewsSettings />);
    const name = await screen.findByRole("textbox", { name: "Name of saved view Mine" });
    expect(name.closest("li")).toHaveTextContent("· 2 filters");
    await user.type(name, " too{Enter}");
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Renamed to “Mine too”", { description: undefined }));
    expect(mocks.renameView).toHaveBeenCalledWith({ id: "v3", name: "Mine too" });
  });

  it("says when deleting fails", async () => {
    mocks.deleteView.mockResolvedValue({ ok: false, error: "View not found" });
    const { user } = renderWithClient(<SavedViewsSettings />);
    await user.click(await screen.findByRole("button", { name: "Delete saved view Everything" }));
    await user.click(screen.getByRole("button", { name: "Delete view" }));
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("Saved view not changed", { description: "View not found" }));
    expect(mocks.toast.success).not.toHaveBeenCalled();
  });

  it("shows a load error with retry", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "GitHub is unavailable" }), { status: 502 })));
    renderWithClient(<SavedViewsSettings />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Saved views could not be loaded");
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("points to the dashboard when there are no saved views", async () => {
    savedViews = [];
    renderWithClient(<SavedViewsSettings />);
    expect(await screen.findByText("No saved views yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to the dashboard" })).toHaveAttribute("href", "/");
  });
});
