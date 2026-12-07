import { renderHook, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PrTable } from "@/components/pr-table/pr-table";
import { RowActions } from "@/components/pr-table/row-actions";
import { useLocalStorage } from "@/hooks/use-local-storage";
import { usePulls } from "@/hooks/use-pulls";
import { PREF_KEYS } from "@/lib/preferences";
import { DEFAULT_FILTERS } from "@/lib/validation/filters";
import { prFixture } from "../fixtures/detail";
import { newQueryClient, Providers, renderWithClient } from "./render";

const mocks = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("./fake-router")).navigationMock);
vi.mock("sonner", () => ({ toast: mocks.toast }));
vi.mock("@/server/actions/pull-requests", () => ({ runPullRequestAction: vi.fn() }));
vi.mock("@/server/actions/bulk", () => ({ previewBulkAction: vi.fn(), runBulkAction: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Row actions", () => {
  const live = prFixture({
    id: "acme/web#7", number: 7, repoFullName: "acme/web", url: "https://github.com/acme/web/pull/7",
    author: { login: "dana", name: "Dana", avatarUrl: null, isBot: false },
  });
  const demo = prFixture({ id: "acme/web#8", number: 8, repoFullName: "acme/web", url: null });

  async function openMenu(pr = live) {
    const onPatchFilters = vi.fn();
    const view = renderWithClient(<RowActions pr={pr} onPatchFilters={onPatchFilters} />);
    await view.user.click(screen.getByRole("button", { name: `Actions for acme/web#${pr.number}` }));
    return { ...view, onPatchFilters };
  }

  it("opens live PRs on GitHub and demo PRs as a deep link, both in a new tab", () => {
    const { unmount } = renderWithClient(<RowActions pr={live} onPatchFilters={vi.fn()} />);
    expect(screen.getByRole("link", { name: "Open on GitHub in a new tab: acme/web#7" })).toHaveAttribute("href", live.url);
    unmount();
    renderWithClient(<RowActions pr={demo} onPatchFilters={vi.fn()} />);
    const link = screen.getByRole("link", { name: "Open in a new tab: acme/web#8" });
    expect(link).toHaveAttribute("href", "?pr=acme%2Fweb%238");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("narrows the table to the PR's repository or author", async () => {
    const first = await openMenu();
    await first.user.click(screen.getByRole("menuitem", { name: "Only this repository" }));
    expect(first.onPatchFilters).toHaveBeenLastCalledWith({ repos: ["acme/web"] });
    first.unmount();
    const second = await openMenu();
    await second.user.click(screen.getByRole("menuitem", { name: "Only PRs by dana" }));
    expect(second.onPatchFilters).toHaveBeenLastCalledWith({ authors: ["dana"] });
  });

  it("copies the reference, and says when the clipboard is unavailable", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const first = await openMenu();
    // user-event installs its own clipboard on setup; replace it after.
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await first.user.click(screen.getByRole("menuitem", { name: "Copy reference" }));
    expect(writeText).toHaveBeenCalledWith("acme/web#7");
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Copied reference"));
    first.unmount();

    writeText.mockRejectedValue(new Error("denied"));
    const second = await openMenu();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await second.user.click(screen.getByRole("menuitem", { name: "Copy reference" }));
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("Clipboard is unavailable in this browser context"));
  });

  it("offers Open on GitHub in the menu for live PRs only", async () => {
    const first = await openMenu();
    expect(screen.getByRole("menuitem", { name: "Open on GitHub" })).toHaveAttribute("href", live.url);
    first.unmount();
    await openMenu(demo);
    expect(screen.queryByRole("menuitem", { name: "Open on GitHub" })).not.toBeInTheDocument();
  });
});

describe("Table pagination", () => {
  // Newest activity first by default, so #1 leads.
  const rows = Array.from({ length: 60 }, (_, i) =>
    prFixture({ id: `acme/web#${i + 1}`, number: i + 1, updatedAt: new Date(Date.UTC(2026, 10, 1, 0, 60 - i)).toISOString() }),
  );
  const renderTable = () =>
    renderWithClient(
      <PrTable rows={rows} now={new Date("2026-11-25T12:00:00Z")} filters={DEFAULT_FILTERS} onPatchFilters={vi.fn()} onClearFilters={vi.fn()} scores={new Map()} bulk={{ labels: [], people: [], simulated: true }} />,
    );
  const firstRow = () => screen.getAllByRole("checkbox", { name: /^Select acme/ })[0]!.getAttribute("aria-label");
  const pageText = () => within(screen.getByRole("navigation", { name: "Pagination" })).getByText(/^Page /).textContent;

  it("moves between first, previous, next and last pages", async () => {
    const { user } = renderTable();
    expect(pageText()).toBe("Page 1 of 3");
    expect(screen.getByRole("button", { name: "First page" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Previous page" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Last page" })); // from page 1, so it differs from Next
    expect(pageText()).toBe("Page 3 of 3");
    expect(firstRow()).toBe("Select acme/web#51");
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Last page" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Previous page" }));
    expect(pageText()).toBe("Page 2 of 3");
    expect(firstRow()).toBe("Select acme/web#26");
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(pageText()).toBe("Page 3 of 3");
    await user.click(screen.getByRole("button", { name: "First page" })); // from page 3, so it differs from Previous
    expect(firstRow()).toBe("Select acme/web#1");
  });

  it("ignores a stored page size that is not offered", () => {
    window.localStorage.setItem(PREF_KEYS.pageSize, "7");
    renderTable();
    expect(pageText()).toBe("Page 1 of 3"); // 25 per page
  });
});

describe("Table states", () => {
  const renderTable = (rows = [prFixture()], filters = DEFAULT_FILTERS, onClearFilters = vi.fn()) =>
    renderWithClient(
      <PrTable rows={rows} now={new Date("2026-11-25T12:00:00Z")} filters={filters} onPatchFilters={vi.fn()} onClearFilters={onClearFilters} scores={new Map()} bulk={{ labels: [], people: [], simulated: true }} />,
    );

  it("describes an empty view without offering to clear filters", () => {
    renderTable([]);
    expect(screen.getByText("Nothing here right now")).toBeInTheDocument();
    expect(screen.getByText(/— no pull requests currently match\.$/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
  });

  it("offers to clear filters when they hide every row", async () => {
    const onClearFilters = vi.fn();
    const { user } = renderTable([], { ...DEFAULT_FILTERS, q: "nothing" }, onClearFilters);
    expect(screen.getByText("No pull requests match these filters")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(onClearFilters).toHaveBeenCalledOnce();
  });

  it("ignores a stored grouping that is not offered", () => {
    window.localStorage.setItem(PREF_KEYS.groupBy, JSON.stringify("colour"));
    renderTable();
    expect(screen.getByRole("combobox", { name: "Group by" })).toHaveTextContent("No grouping");
  });
});

describe("useLocalStorage", () => {
  it("falls back when the stored value is not valid JSON, and recovers once a value is saved", async () => {
    window.localStorage.setItem("k", "{not json");
    const { result } = renderHook(() => useLocalStorage("k", { dense: true }));
    expect(result.current[0]).toEqual({ dense: true });
    result.current[1]({ dense: false });
    await waitFor(() => expect(result.current[0]).toEqual({ dense: false }));
  });

  it("keeps working when storage is blocked", () => {
    const blocked = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    const { result } = renderHook(() => useLocalStorage("k", 25));
    expect(result.current[0]).toBe(25);
    expect(() => result.current[1](50)).not.toThrow();
  });
});

describe("usePulls", () => {
  const wrapper = ({ children }: { children: ReactNode }) => <Providers client={newQueryClient()}>{children}</Providers>;
  const respond = (status: number, body?: unknown) =>
    vi.stubGlobal("fetch", vi.fn(async () => new Response(body === undefined ? "oops" : JSON.stringify(body), { status })));

  it.each([
    [502, { error: "GitHub is rate limiting this account" }, "GitHub is rate limiting this account"],
    [502, undefined, "GitHub data could not be loaded"],
    [500, undefined, "Request failed (500)"],
  ])("explains a %i response", async (status, body, message) => {
    respond(status, body);
    const { result } = renderHook(() => usePulls(), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.message).toBe(message);
  });

  it("sends the browser to sign-in when the session has expired", async () => {
    respond(401, { error: "Unauthorised" });
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    const { result } = renderHook(() => usePulls(), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(assign).toHaveBeenCalledWith("/sign-in");
    expect(result.current.error?.message).toBe("Sign in required");
  });
});
