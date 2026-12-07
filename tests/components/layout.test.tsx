import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { AccountMenu } from "@/components/layout/account-menu";
import { AppShell } from "@/components/layout/app-shell";
import { generateDemoData } from "@/lib/demo/generator";
import { PREF_KEYS } from "@/lib/preferences";
import { DEFAULT_SCORING_RULES } from "@/lib/scoring/score";
import { DEFAULT_FILTERS } from "@/lib/validation/filters";
import type { PullsPayload } from "@/types/pr";
import { router } from "./fake-router";
import { renderWithClient } from "./render";

const mocks = vi.hoisted(() => ({
  theme: { theme: "system", resolvedTheme: "light", setTheme: vi.fn() },
  signIn: vi.fn(),
  signOut: vi.fn(),
  exitDemo: vi.fn(),
  adminLogout: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("next/navigation", async () => (await import("./fake-router")).navigationMock);
vi.mock("next-themes", () => ({ useTheme: () => mocks.theme }));
vi.mock("sonner", () => ({ toast: mocks.toast }));
vi.mock("@/server/actions/session", () => ({ signInWithGitHub: mocks.signIn, signOutAction: mocks.signOut, exitDemo: mocks.exitDemo }));
vi.mock("@/server/actions/admin", () => ({ adminLogoutAction: mocks.adminLogout }));
vi.mock("@/server/actions/user-settings", () => ({ markNotificationsReadAction: vi.fn() }));

const NOW = new Date("2026-11-25T12:00:00Z");
const demo = generateDemoData(NOW);
let payload: PullsPayload;
let pullsStatus: number;
const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  if (url === "/api/pulls") return pullsStatus === 200 ? json(payload) : json({ error: "GitHub data could not be loaded" }, pullsStatus);
  if (url === "/api/notifications") return json({ items: [], unread: 4 });
  if (url === "/api/sync" && init?.method === "POST") return json({ ok: true });
  throw new Error(`unexpected fetch ${url}`);
});

beforeEach(() => {
  vi.clearAllMocks();
  router.setUrl("/");
  payload = {
    mode: "demo",
    ...demo,
    savedViews: [{ id: "sv1", name: "Drafts in web", filters: { ...DEFAULT_FILTERS, view: "drafts", repos: [demo.repositories[0]!.fullName] } }],
    scoring: DEFAULT_SCORING_RULES,
    fetchedAt: NOW.toISOString(),
  };
  pullsStatus = 200;
  vi.stubGlobal("fetch", fetchMock);
  window.localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

async function renderShell(canLeaveDemo = true) {
  const view = renderWithClient(<AppShell canLeaveDemo={canLeaveDemo}><p>Page content</p></AppShell>);
  await screen.findByRole("button", { name: `Account menu for ${demo.viewer.login}` });
  return view;
}
const sidebar = () => screen.getByRole("complementary", { name: "Sidebar" });
const nav = () => within(sidebar()).getByRole("navigation", { name: "Main" });
const navLink = (name: string | RegExp) => within(nav()).getByRole("link", { name });

describe("AppShell", () => {
  it("shows the page with a demo banner in demo mode only", async () => {
    const { unmount } = await renderShell();
    expect(screen.getByText("Page content")).toBeInTheDocument();
    expect(screen.getByText(/Demo mode\./).parentElement).toHaveTextContent("every action is simulated; nothing is sent to GitHub");
    unmount();
    payload.mode = "github";
    await renderShell();
    expect(screen.queryByText(/Demo mode\./)).not.toBeInTheDocument();
  });

  it("collapses the sidebar from its button or [, and remembers it", async () => {
    const { user } = await renderShell();
    const toggle = screen.getByRole("button", { name: "Collapse sidebar ([)" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await user.click(toggle);
    expect(screen.getByRole("button", { name: "Expand sidebar ([)" })).toHaveAttribute("aria-expanded", "false");
    expect(window.localStorage.getItem(PREF_KEYS.sidebarCollapsed)).toBe("true");
    expect(within(sidebar()).getByText("Dashboard")).toHaveClass("sr-only"); // labels stay for screen readers
    await user.keyboard("[["); // "[[" is a literal [ in user-event syntax
    expect(screen.getByRole("button", { name: "Collapse sidebar ([)" })).toBeInTheDocument();
  });

  it("opens the shortcuts help with ?, focuses search with /, and toggles density with D", async () => {
    const { user } = await renderShell();
    await user.keyboard("?");
    const help = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    expect(within(help).getByText("Open command palette")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.keyboard("/");
    expect(screen.getByRole("searchbox", { name: "Search pull requests" })).toHaveFocus();
    await user.click(screen.getByText("Page content"));
    await user.keyboard("d");
    expect(window.localStorage.getItem(PREF_KEYS.density)).toBe('"comfortable"');
    await user.keyboard("d");
    expect(window.localStorage.getItem(PREF_KEYS.density)).toBe('"compact"');
  });

  it("opens the command palette from the wide and the narrow header button, and the shortcuts help from its button", async () => {
    const { user } = await renderShell();
    for (const button of [screen.getByRole("button", { name: /^Command/ }), screen.getByRole("button", { name: "Open command palette" })]) {
      await user.click(button);
      expect(await screen.findByRole("dialog", { name: "Command palette" })).toBeInTheDocument();
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    }
    await user.click(screen.getByRole("button", { name: "Keyboard shortcuts (?)" }));
    expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
  });

  it("opens the mobile navigation from the header, and closes it once a link is followed", async () => {
    const { user } = await renderShell();
    await user.click(screen.getByRole("button", { name: "Open navigation" }));
    const drawer = await screen.findByRole("dialog", { name: "BranchOps" });
    await user.click(within(within(drawer).getByRole("navigation", { name: "Main" })).getByRole("link", { name: /Analytics/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("ignores single-key shortcuts while typing", async () => {
    const { user } = await renderShell();
    await user.type(screen.getByRole("searchbox", { name: "Search pull requests" }), "d[[?");
    expect(window.localStorage.getItem(PREF_KEYS.density)).toBeNull();
    expect(window.localStorage.getItem(PREF_KEYS.sidebarCollapsed)).toBeNull();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("still refetches and confirms when the cache-bypass call cannot reach the server", async () => {
    const original = fetchMock.getMockImplementation()!;
    onTestFinished(() => void fetchMock.mockImplementation(original));
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/sync") throw new TypeError("Failed to fetch");
      return original(url, init);
    });
    const { user } = await renderShell();
    const before = fetchMock.mock.calls.filter(([u]) => u === "/api/pulls").length;
    await user.keyboard("r");
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Pull requests refreshed"));
    expect(fetchMock.mock.calls.filter(([u]) => u === "/api/pulls").length).toBeGreaterThan(before);
  });

  it("refreshes with R: bypasses the server cache, refetches and confirms", async () => {
    const { user } = await renderShell();
    await user.keyboard("r");
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Pull requests refreshed"));
    expect(fetchMock).toHaveBeenCalledWith("/api/sync", { method: "POST" });
    expect(fetchMock.mock.calls.filter(([u]) => u === "/api/pulls").length).toBeGreaterThan(1);
  });

  it("says when a refresh failed and the last data is still shown", async () => {
    const { user } = await renderShell();
    pullsStatus = 502;
    await user.click(screen.getByRole("button", { name: "Refresh data (R)" }));
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("Refresh failed", { description: "Showing the last data that loaded." }));
    expect(screen.getByText("Page content")).toBeInTheDocument();
  });
});

describe("Sidebar navigation", () => {
  it("counts every view, and the saved view with its own filters", async () => {
    await renderShell();
    const open = demo.pullRequests.filter((p) => p.state === "OPEN").length;
    expect(navLink(/^All pull requests/)).toHaveTextContent(new RegExp(`${open}$`));
    const saved = navLink(/^Drafts in web/);
    const href = new URL(saved.getAttribute("href")!, "http://x");
    expect(Object.fromEntries(href.searchParams)).toEqual({ view: "drafts", repo: demo.repositories[0]!.fullName, sv: "sv1" });
    await waitFor(() => expect(navLink(/^Notifications/)).toHaveTextContent(/4$/));
  });

  it("marks the current page, view and saved view", async () => {
    router.setUrl("/?view=drafts&repo=x&sv=sv1");
    await renderShell();
    expect(navLink(/^Drafts in web/)).toHaveAttribute("aria-current", "page");
    expect(navLink(/^Dashboard/)).not.toHaveAttribute("aria-current");
    act(() => router.setUrl("/?view=stale"));
    expect(navLink(/^Stale pull requests/)).toHaveAttribute("aria-current", "page");
    expect(navLink(/^Drafts in web/)).not.toHaveAttribute("aria-current");
    act(() => router.setUrl("/settings/scoring"));
    expect(navLink("Prioritisation")).toHaveAttribute("aria-current", "page");
  });

  it("switches organisation, and marks it only when nothing else is filtered", async () => {
    router.setUrl("/?org=acme-corp");
    await renderShell();
    expect(navLink("Acme Corp")).toHaveAttribute("href", "/?org=acme-corp");
    expect(navLink("Acme Corp")).toHaveAttribute("aria-current", "page");
    act(() => router.setUrl("/?org=acme-corp&view=stale"));
    expect(navLink("Acme Corp")).not.toHaveAttribute("aria-current");
  });

  it("lists favourite repositories that are included", async () => {
    await renderShell();
    const favourites = demo.repositories.filter((r) => r.favourite && r.included);
    expect(favourites.length).toBeGreaterThan(0);
    for (const r of favourites) expect(navLink(r.fullName)).toHaveAttribute("href", `/?repo=${encodeURIComponent(r.fullName)}`);
  });
});

describe("Global search", () => {
  it("puts the search in the URL, and shows searches made elsewhere", async () => {
    const { user } = await renderShell();
    const box = screen.getByRole("searchbox", { name: "Search pull requests" });
    await user.type(box, "#42");
    expect(router.replace).toHaveBeenLastCalledWith("/?q=%2342", { scroll: false });
    act(() => router.setUrl("/?q=login"));
    expect(box).toHaveValue("login");
  });
});

describe("Command palette", () => {
  async function openPalette() {
    const view = await renderShell();
    await view.user.keyboard("{Control>}k{/Control}");
    const dialog = await screen.findByRole("dialog", { name: "Command palette" });
    return { ...view, dialog };
  }

  it("opens and closes with Ctrl+K, even while typing", async () => {
    const { user } = await renderShell();
    await user.click(screen.getByRole("searchbox", { name: "Search pull requests" }));
    await user.keyboard("{Control>}k{/Control}");
    expect(await screen.findByRole("dialog", { name: "Command palette" })).toBeInTheDocument();
    await user.keyboard("{Control>}k{/Control}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Command palette" })).not.toBeInTheDocument());
  });

  it("jumps to a view from clean filters, and closes", async () => {
    router.setUrl("/?q=old&branch=main");
    const { user, dialog } = await openPalette();
    await user.type(within(dialog).getByRole("combobox"), "merge conflicts");
    await user.click(within(dialog).getByRole("option", { name: /Merge conflicts/ }));
    expect(router.replace).toHaveBeenLastCalledWith("/?view=conflicts", { scroll: false });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Command palette" })).not.toBeInTheDocument());
  });

  it("opens a saved view with its own filters", async () => {
    const { user, dialog } = await openPalette();
    await user.click(within(dialog).getByRole("option", { name: "Drafts in web" }));
    const url = new URL(router.replace.mock.lastCall![0], "http://x");
    expect(url.searchParams.get("sv")).toBe("sv1");
    expect(url.searchParams.get("view")).toBe("drafts");
  });

  it("finds an open pull request by title and narrows the dashboard to it", async () => {
    const pr = demo.pullRequests.find((p) => p.state === "OPEN")!;
    const { user, dialog } = await openPalette();
    await user.type(within(dialog).getByRole("combobox"), pr.title);
    await user.click(within(dialog).getAllByRole("option", { name: new RegExp(`${pr.repoFullName}#${pr.number}$`) })[0]!);
    const url = new URL(router.replace.mock.lastCall![0], "http://x");
    expect(url.searchParams.get("repo")).toBe(pr.repoFullName);
    expect(url.searchParams.get("q")).toBe(`#${pr.number}`);
  });

  it("runs actions: pages, theme, sidebar and shortcuts", async () => {
    const { user, dialog } = await openPalette();
    await user.click(within(dialog).getByRole("option", { name: "Open analytics" }));
    expect(router.push).toHaveBeenLastCalledWith("/analytics");

    await user.keyboard("{Control>}k{/Control}");
    await user.click(await screen.findByRole("option", { name: "Switch to dark mode" }));
    expect(mocks.theme.setTheme).toHaveBeenCalledWith("dark");

    await user.keyboard("{Control>}k{/Control}");
    await user.click(await screen.findByRole("option", { name: /Toggle sidebar/ }));
    expect(window.localStorage.getItem(PREF_KEYS.sidebarCollapsed)).toBe("true");

    await user.keyboard("{Control>}k{/Control}");
    await user.click(await screen.findByRole("option", { name: /Keyboard shortcuts/ }));
    expect(await screen.findByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
  });

  it("opens notifications, clears every filter, and switches a dark theme back to light", async () => {
    mocks.theme.resolvedTheme = "dark";
    try {
      router.setUrl("/?q=old&view=drafts");
      const { user, dialog } = await openPalette();
      await user.click(within(dialog).getByRole("option", { name: "Open notifications" }));
      expect(router.push).toHaveBeenLastCalledWith("/notifications");

      await user.keyboard("{Control>}k{/Control}");
      await user.click(await screen.findByRole("option", { name: "Clear all filters" }));
      expect(router.push).toHaveBeenLastCalledWith("/"); // pushed: we are on /notifications now

      await user.keyboard("{Control>}k{/Control}");
      await user.click(await screen.findByRole("option", { name: "Switch to light mode" }));
      expect(mocks.theme.setTheme).toHaveBeenCalledWith("light");
    } finally {
      mocks.theme.resolvedTheme = "light";
    }
  });

  it("says when nothing matches", async () => {
    const { user, dialog } = await openPalette();
    await user.type(within(dialog).getByRole("combobox"), "zzzz-nothing-like-this");
    expect(within(dialog).getByText("No results.")).toBeInTheDocument();
  });
});

describe("Account and theme menus", () => {
  it("in demo mode, offers GitHub sign-in and leaving the demo when allowed", async () => {
    const { user } = renderWithClient(<AccountMenu viewer={demo.viewer} mode="demo" canLeaveDemo />);
    await user.click(screen.getByRole("button", { name: `Account menu for ${demo.viewer.login}` }));
    expect(screen.getByRole("menu")).toHaveTextContent("Simulated");
    await user.click(screen.getByRole("menuitem", { name: "Exit demo" }));
    expect(mocks.exitDemo).toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: `Account menu for ${demo.viewer.login}` }));
    await user.click(screen.getByRole("menuitem", { name: "Sign in with GitHub" }));
    expect(mocks.signIn).toHaveBeenCalled();
  });

  it("in demo mode without a way out, only offers logging out of BranchOps", async () => {
    const { user } = renderWithClient(<AccountMenu viewer={demo.viewer} mode="demo" canLeaveDemo={false} />);
    await user.click(screen.getByRole("button", { name: `Account menu for ${demo.viewer.login}` }));
    expect(screen.queryByRole("menuitem", { name: "Exit demo" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Log out" }));
    expect(mocks.adminLogout).toHaveBeenCalled();
  });

  it("when signed in to GitHub, offers signing out of it", async () => {
    const { user } = renderWithClient(<AccountMenu viewer={demo.viewer} mode="github" canLeaveDemo={false} />);
    await user.click(screen.getByRole("button", { name: `Account menu for ${demo.viewer.login}` }));
    expect(screen.getByRole("menuitem", { name: "Admin account" })).toHaveAttribute("href", "/settings/admin");
    await user.click(screen.getByRole("menuitem", { name: "Sign out of GitHub" }));
    expect(mocks.signOut).toHaveBeenCalled();
  });

  it("chooses light, dark or system theme", async () => {
    const { user } = await renderShell();
    await user.click(screen.getByRole("button", { name: "Change theme" }));
    expect(screen.getByRole("menuitemradio", { name: "System" })).toBeChecked();
    await user.click(screen.getByRole("menuitemradio", { name: "Dark" }));
    expect(mocks.theme.setTheme).toHaveBeenCalledWith("dark");
  });
});
