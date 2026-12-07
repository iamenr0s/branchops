import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dashboard } from "@/components/dashboard/dashboard";
import { generateDemoData } from "@/lib/demo/generator";
import { PREF_KEYS } from "@/lib/preferences";
import { DEFAULT_SCORING_RULES } from "@/lib/scoring/score";
import { DEFAULT_FILTERS } from "@/lib/validation/filters";
import type { PullsPayload } from "@/types/pr";
import type { SavedView } from "@/types/settings";
import { router } from "./fake-router";
import { renderWithClient } from "./render";

const mocks = vi.hoisted(() => ({
  saveView: vi.fn(),
  updateViewFilters: vi.fn(),
  preview: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
vi.mock("next/navigation", async () => (await import("./fake-router")).navigationMock);
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("sonner", () => ({ toast: mocks.toast }));
vi.mock("@/server/actions/user-settings", () => ({ saveViewAction: mocks.saveView, updateViewFiltersAction: mocks.updateViewFilters }));
vi.mock("@/server/actions/bulk", () => ({ previewBulkAction: mocks.preview, runBulkAction: vi.fn() }));
vi.mock("@/server/actions/pull-requests", () => ({ runPullRequestAction: vi.fn() }));

const NOW = new Date("2026-11-25T12:00:00Z");
const demo = generateDemoData(NOW);
let payload: PullsPayload;
let status: number;
const fetchMock = vi.fn(async (url: string) => {
  if (url !== "/api/pulls") throw new Error(`unexpected fetch ${url}`);
  const body = status === 200 ? payload : { error: "GitHub data could not be loaded" };
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
});

beforeEach(() => {
  vi.clearAllMocks();
  router.setQuery("");
  payload = { mode: "demo", ...demo, savedViews: [], scoring: DEFAULT_SCORING_RULES, fetchedAt: NOW.toISOString() };
  status = 200;
  vi.stubGlobal("fetch", fetchMock);
  window.localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

async function renderDashboard(query = "") {
  router.setQuery(query);
  const view = renderWithClient(<Dashboard />);
  await screen.findByRole("group", { name: "Summary" });
  return view;
}
const heading = () => screen.getByRole("heading", { level: 1 });
const rowCheckboxes = () => screen.queryAllByRole("checkbox", { name: /^Select .+#\d+$/ });
const card = (label: string) => within(screen.getByRole("group", { name: "Summary" })).getByRole("button", { name: new RegExp(`${label}$`) });
const cardCount = (label: string) => Number(card(label).textContent!.match(/^\d+/)![0]);

describe("Dashboard", () => {
  it("shows a skeleton, then every open PR with the summary count matching the table", async () => {
    router.setQuery("");
    renderWithClient(<Dashboard />);
    expect(document.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    await screen.findByRole("group", { name: "Summary" });
    const open = demo.pullRequests.filter((p) => p.state === "OPEN").length;
    expect(cardCount("Open PRs")).toBe(open);
    expect(heading()).toHaveTextContent(`All pull requests ${open}`);
    expect(rowCheckboxes()).toHaveLength(25);
    expect(screen.getByText(`Page 1 of ${Math.ceil(open / 25)}`)).toBeInTheDocument();
  });

  it.each(["Ready to merge", "Failed checks", "Merge conflicts", "Drafts", "Merged this week", "Needs my review"])(
    "filters the table to the %s card, and the table agrees with the card's count",
    async (label) => {
      const { user } = await renderDashboard();
      const expected = cardCount(label);
      expect(expected).toBeGreaterThan(0); // the demo data must exercise every card
      await user.click(card(label));
      await waitFor(() => expect(card(label)).toHaveAttribute("aria-pressed", "true"));
      expect(heading()).toHaveTextContent(new RegExp(` ${expected}$`));
      expect(rowCheckboxes()).toHaveLength(Math.min(25, expected));
    },
  );

  it("starts a card's view from clean filters, keeping the open PR", async () => {
    const { user } = await renderDashboard("branch=main&draft=exclude&pr=acme%2Fweb%2342");
    await user.click(card("Failed checks"));
    expect(router.replace).toHaveBeenLastCalledWith("/?view=failed-checks&pr=acme%2Fweb%2342", { scroll: false });
  });

  it("shows an empty state for filters that match nothing, and clears them while keeping the view", async () => {
    const { user } = await renderDashboard("view=drafts&q=no-such-pull-request");
    expect(screen.getByText("No pull requests match these filters")).toBeInTheDocument();
    await user.click(within(screen.getByRole("region", { name: "Pull requests" })).getByRole("button", { name: "Clear filters" }));
    expect(router.replace).toHaveBeenLastCalledWith("/?view=drafts", { scroll: false });
    expect(rowCheckboxes().length).toBeGreaterThan(0);
  });

  it("filters by organisation from the filter bar", async () => {
    const { user } = await renderDashboard();
    const org = demo.organisations[0]!.login;
    await user.click(within(screen.getByRole("toolbar", { name: "Filters" })).getByRole("button", { name: "Organisation" }));
    await user.click(await screen.findByRole("option", { name: new RegExp(`^${org}`) }));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    const url = new URL(router.replace.mock.lastCall![0], "http://x");
    expect(url.searchParams.getAll("org")).toEqual([org]);
  });

  it("shows a load error with retry, and recovers", async () => {
    status = 502;
    const { user } = renderWithClient(<Dashboard />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("GitHub data could not be loaded");
    status = 200;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("group", { name: "Summary" })).toBeInTheDocument();
  });
});

describe("PR table", () => {
  it("keeps the table when a refresh fails, says when the data is from, and retries", async () => {
    const { user, queryClient } = await renderDashboard();
    const rows = rowCheckboxes().length;
    status = 502;
    await queryClient.refetchQueries();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The last refresh failed (GitHub data could not be loaded). Showing data from 12:00 UTC.");
    expect(rowCheckboxes()).toHaveLength(rows);
    status = 200;
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("returns to all pull requests from the summary's first stop", async () => {
    const { user } = await renderDashboard("view=drafts");
    await user.click(card("Open PRs"));
    expect(router.replace).toHaveBeenLastCalledWith("/", { scroll: false });
    await waitFor(() => expect(card("Open PRs")).toHaveAttribute("aria-pressed", "true"));
  });

  it("pages through results and remembers the page size", async () => {
    const { user } = await renderDashboard();
    expect(screen.getByRole("button", { name: "Previous page" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText(/^Page 2 of/)).toBeInTheDocument();
    await user.click(screen.getByRole("combobox", { name: "Rows per page" }));
    await user.click(await screen.findByRole("option", { name: "100" }));
    expect(screen.getByText("Page 1 of 1")).toBeInTheDocument();
    expect(window.localStorage.getItem(PREF_KEYS.pageSize)).toBe("100");
  });

  it("sorts by latest activity first, and by another column when its header is clicked", async () => {
    const { user } = await renderDashboard();
    expect(screen.getByRole("columnheader", { name: /Last activity/ })).toHaveAttribute("aria-sort", "descending");
    const repo = screen.getByRole("columnheader", { name: /^Repository/ });
    const firstRepo = () => within(screen.getAllByRole("row")[1]!).getAllByRole("cell")[1]!.textContent;
    await user.click(within(repo).getByRole("button"));
    expect(repo).toHaveAttribute("aria-sort", "ascending");
    const ascFirst = firstRepo();
    await user.click(within(repo).getByRole("button"));
    expect(repo).toHaveAttribute("aria-sort", "descending");
    expect(firstRepo()).not.toBe(ascFirst);
    expect(screen.getByRole("columnheader", { name: /Last activity/ })).not.toHaveAttribute("aria-sort");
  });

  it("groups rows, and a group can be collapsed", async () => {
    const { user } = await renderDashboard();
    await user.click(screen.getByRole("combobox", { name: "Group by" }));
    await user.click(await screen.findByRole("option", { name: "Group: Repository" }));
    const groups = screen.getAllByRole("button", { expanded: true });
    expect(groups.length).toBeGreaterThan(1);
    const before = rowCheckboxes().length;
    await user.click(groups[0]!);
    expect(groups[0]).toHaveAttribute("aria-expanded", "false");
    expect(rowCheckboxes().length).toBeLessThan(before);
  });

  it("shows a hidden column when picked, and remembers it", async () => {
    const { user } = await renderDashboard();
    expect(screen.queryByRole("columnheader", { name: /^Author/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Columns" }));
    await user.click(await screen.findByRole("menuitemcheckbox", { name: "Author" }));
    await user.keyboard("{Escape}"); // the open menu hides the table from assistive tech
    expect(screen.getByRole("columnheader", { name: /^Author/ })).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem(PREF_KEYS.columns)!)).toMatchObject({ author: true });
  });

  it("switches density", async () => {
    const { user } = await renderDashboard();
    await user.click(screen.getByRole("button", { name: /^Density: compact/ }));
    expect(screen.getByRole("button", { name: /^Density: comfortable/ })).toBeInTheDocument();
    expect(window.localStorage.getItem(PREF_KEYS.density)).toBe('"comfortable"');
    await user.click(screen.getByRole("button", { name: /^Density: comfortable/ }));
    expect(window.localStorage.getItem(PREF_KEYS.density)).toBe('"compact"');
  });

  it("opens a PR from its title and marks that row's title as current", async () => {
    const { user } = await renderDashboard();
    const [first, second] = [...document.querySelectorAll<HTMLButtonElement>("button[data-open-pr]")].map((b) => b.dataset.openPr!);
    const title = (id: string) => document.querySelector(`button[data-open-pr="${CSS.escape(id)}"]`);
    await user.click(title(first!)!);
    expect(new URL(router.replace.mock.lastCall![0] as string, "http://x").searchParams.get("pr")).toBe(first);
    await waitFor(() => expect(title(first!)).toHaveAttribute("aria-current", "true"));
    expect(title(second!)).not.toHaveAttribute("aria-current");
  });

  it("selects rows, offers bulk actions for them, and clears the selection", async () => {
    mocks.preview.mockResolvedValue({ ok: true, data: [] });
    const { user } = await renderDashboard();
    const [a, b] = rowCheckboxes();
    await user.click(a!);
    await user.click(b!);
    const bar = screen.getByRole("region", { name: "Selection" });
    expect(bar).toHaveTextContent("2 selected");
    await user.click(within(bar).getByRole("button", { name: "Bulk actions" }));
    await user.click(await screen.findByRole("menuitem", { name: /^Close/ }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("Simulated");
    const picked = [a, b].map((c) => c!.getAttribute("aria-label")!.replace(/^Select /, ""));
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledOnce());
    const [{ action, prIds }] = mocks.preview.mock.lastCall!;
    expect(action).toEqual({ type: "close" });
    expect([...prIds].sort()).toEqual(picked.sort());
    await user.keyboard("{Escape}");
    await user.click(within(screen.getByRole("region", { name: "Selection" })).getByRole("button", { name: "Clear selection" }));
    expect(screen.queryByRole("region", { name: "Selection" })).not.toBeInTheDocument();
  });

  it("selects the whole page at once", async () => {
    const { user } = await renderDashboard();
    await user.click(screen.getByRole("checkbox", { name: "Select all on this page" }));
    expect(screen.getByRole("region", { name: "Selection" })).toHaveTextContent("25 selected");
  });
});

describe("Saved views", () => {
  it("saves the current filters as a named view and opens it", async () => {
    const saved: SavedView = { id: "sv-new", name: "Draft work", filters: { ...DEFAULT_FILTERS, view: "drafts" } };
    mocks.saveView.mockResolvedValue({ ok: true, simulated: true, data: saved });
    const { user } = await renderDashboard("view=drafts");
    await user.click(screen.getByRole("button", { name: "Save view" }));
    const dialog = screen.getByRole("dialog", { name: "Save view" });
    await user.type(within(dialog).getByLabelText("Name"), "Draft work");
    await user.click(within(dialog).getByRole("button", { name: "Save view" }));
    await waitFor(() => expect(mocks.saveView).toHaveBeenCalledWith({ name: "Draft work", filters: expect.objectContaining({ view: "drafts" }) }));
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("View “Draft work” saved", { description: "Simulated: saved in the demo only." }));
    await waitFor(() => expect(new URL(router.replace.mock.lastCall![0], "http://x").searchParams.get("sv")).toBe("sv-new"));
  });

  it("shows a saved view by name, and offers to update it once its filters change", async () => {
    payload.savedViews = [{ id: "sv1", name: "My drafts", filters: { ...DEFAULT_FILTERS, view: "drafts" } }];
    mocks.updateViewFilters.mockResolvedValue({ ok: true, simulated: true, data: payload.savedViews[0] });
    const { unmount } = await renderDashboard("view=drafts&sv=sv1");
    expect(heading()).toHaveTextContent(/^My drafts/);
    expect(screen.queryByRole("button", { name: "Update “My drafts”" })).not.toBeInTheDocument();
    unmount();
    const { user } = await renderDashboard("view=drafts&draft=exclude&sv=sv1");
    await user.click(screen.getByRole("button", { name: "Update “My drafts”" }));
    await waitFor(() => expect(mocks.updateViewFilters).toHaveBeenCalledWith({ id: "sv1", filters: expect.objectContaining({ draft: "exclude" }) }));
  });

  it("reports a failed save and keeps the dialog open", async () => {
    mocks.saveView.mockResolvedValue({ ok: false, error: "A view needs a name" });
    const { user } = await renderDashboard();
    await user.click(screen.getByRole("button", { name: "Save view" }));
    await user.type(screen.getByLabelText("Name"), "x");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save view" }));
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("View not saved", { description: "A view needs a name" }));
    expect(screen.getByRole("dialog", { name: "Save view" })).toBeInTheDocument();
  });
});
