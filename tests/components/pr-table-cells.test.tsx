import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { FilterBar } from "@/components/filters/filter-bar";
import type { PrScores } from "@/components/pr-table/columns";
import { PrTable } from "@/components/pr-table/pr-table";
import { getFacets } from "@/lib/filters/facets";
import { PREF_KEYS } from "@/lib/preferences";
import { DEFAULT_FILTERS, type FilterState } from "@/lib/validation/filters";
import type { PullRequest } from "@/types/pr";
import { prFixture } from "../fixtures/detail";
import { renderWithClient } from "./render";

vi.mock("next/navigation", async () => (await import("./fake-router")).navigationMock);
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/server/actions/pull-requests", () => ({ runPullRequestAction: vi.fn() }));
vi.mock("@/server/actions/bulk", () => ({ previewBulkAction: vi.fn(), runBulkAction: vi.fn() }));

const NOW = new Date("2026-11-25T12:00:00Z");
const rows: PullRequest[] = [
  prFixture({ id: "acme/web#1", number: 1, title: "Approved, no checks", ciStatus: "NONE", reviewDecision: "APPROVED" }),
  prFixture({
    id: "acme/web#2", number: 2, title: "Draft with conflicts", isDraft: true, ciStatus: "FAILURE", reviewDecision: "CHANGES_REQUESTED",
    mergeable: "CONFLICTING", unresolvedThreads: 3, additions: 120, deletions: 7, headRef: "feature/long-branch-name", baseRef: "develop",
    labels: [{ name: "bug", color: "d73a4a" }, { name: "ui", color: "0e8a16" }, { name: "p1", color: "b60205" }],
  }),
  prFixture({ id: "acme/web#3", number: 3, title: "Still checking", ciStatus: "PENDING", reviewDecision: "REVIEW_REQUIRED", mergeable: "UNKNOWN" }),
];
const scores: PrScores = new Map([
  ["acme/web#1", { score: 0, parts: [], multiplier: 1, category: "ready" }],
  ["acme/web#2", { score: 45, parts: [{ label: "CI failing", points: 30 }, { label: "Draft", points: -10 }], multiplier: 1.5, category: "wip" }],
  ["acme/web#3", { score: 12, parts: [{ label: "Awaiting review", points: 12 }], multiplier: 1, category: "waiting" }],
]);

function renderTable() {
  return renderWithClient(
    <PrTable rows={rows} now={NOW} filters={DEFAULT_FILTERS} onPatchFilters={vi.fn()} onClearFilters={vi.fn()} scores={scores} bulk={{ labels: [], people: [], simulated: true }} />,
  );
}
const row = (number: number) => screen.getByRole("checkbox", { name: `Select acme/web#${number}` }).closest("tr")!;
const cell = (number: number, column: string) => {
  const index = screen.getAllByRole("columnheader").findIndex((h) => h.textContent?.startsWith(column));
  return within(row(number)).getAllByRole("cell")[index]!;
};
const firstTitles = () => screen.getAllByRole("checkbox", { name: /^Select acme/ }).map((c) => c.getAttribute("aria-label")!.replace("Select ", ""));

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(PREF_KEYS.columns, "{}"); // every column visible
});

describe("PR table cells", () => {
  it("shows each column's value in words, not only colour", () => {
    renderTable();
    expect(within(row(2)).getByLabelText("Draft")).toBeInTheDocument();
    expect(cell(2, "Conflicts")).toHaveTextContent("Conflicts");
    expect(cell(3, "Conflicts")).toHaveTextContent("Checking…");
    expect(cell(1, "Conflicts")).toHaveTextContent("None");
    expect(cell(2, "Conversations")).toHaveTextContent("3 unresolved");
    expect(cell(2, "Changes")).toHaveTextContent("+120 −7");
    expect(within(cell(2, "Branches")).getByTitle("feature/long-branch-name → develop")).toHaveTextContent("feature/long-branch-name→develop");
    expect(cell(2, "Labels")).toHaveTextContent("bugui+1"); // two chips, then the count of the rest
    expect(within(cell(2, "Labels")).getByTitle("bug, ui, p1")).toBeInTheDocument();
    expect(cell(2, "Category")).toHaveTextContent("Work in progress");
    expect(cell(2, "CI/CD")).toHaveTextContent("Failing");
    expect(cell(2, "Review")).toHaveTextContent("Changes requested");
  });

  it("explains the priority score on focus", async () => {
    const { user } = renderTable();
    await user.tab();
    screen.getByRole("button", { name: "Priority 45, show breakdown" }).focus();
    const tip = await screen.findByRole("tooltip");
    expect(tip).toHaveTextContent("CI failing+30");
    expect(tip).toHaveTextContent("Draft-10");
    expect(tip).toHaveTextContent("× 1.5 repository importance");
    await user.keyboard("{Escape}");
    screen.getByRole("button", { name: "Priority 0, show breakdown" }).focus();
    await waitFor(() => expect(screen.getByRole("tooltip")).toHaveTextContent("No factors apply"));
  });

  it.each([
    ["CI/CD", ["acme/web#2", "acme/web#3", "acme/web#1"]],
    ["Review", ["acme/web#2", "acme/web#3", "acme/web#1"]],
    ["Priority", ["acme/web#2", "acme/web#3", "acme/web#1"]],
  ])("sorts %s by what needs attention first, not alphabetically", async (column, order) => {
    const { user } = renderTable();
    await user.click(within(screen.getAllByRole("columnheader").find((h) => h.textContent?.startsWith(column))!).getByRole("button"));
    expect(firstTitles()).toEqual(order);
  });

  it("names groups in words", async () => {
    const { user } = renderTable();
    await user.click(screen.getByRole("combobox", { name: "Group by" }));
    await user.click(await screen.findByRole("option", { name: "Group: CI status" }));
    expect(screen.getAllByRole("button", { expanded: true }).map((b) => b.textContent)).toEqual(expect.arrayContaining(["No checks1", "Failing1", "Running1"]));
  });
});

describe("FilterBar", () => {
  const facets = getFacets(rows);
  function renderBar(filters: FilterState = DEFAULT_FILTERS) {
    const onChange = vi.fn();
    return { ...renderWithClient(<FilterBar filters={filters} facets={facets} onChange={onChange} />), onChange };
  }

  it("filters by CI status with readable labels", async () => {
    const { user, onChange } = renderBar();
    await user.click(screen.getByRole("button", { name: "CI" }));
    await user.click(await screen.findByRole("option", { name: /^Failing/ }));
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_FILTERS, ci: ["FAILURE"] });
  });

  it.each([
    ["Organisation", "acme", { orgs: ["acme"] }],
    ["Repository", "acme/web", { repos: ["acme/web"] }],
    ["Author", "alice", { authors: ["alice"] }],
    ["Reviewer", "dave", { reviewers: ["dave"] }],
    ["Label", "bug", { labels: ["bug"] }],
    ["Review", "Changes requested", { review: ["CHANGES_REQUESTED"] }],
    ["Readiness", "Blocked", { readiness: ["BLOCKED"] }],
  ])("filters by %s, picking %s", async (picker, option, expected) => {
    const { user, onChange } = renderBar();
    await user.click(screen.getByRole("button", { name: picker }));
    await user.click(await screen.findByRole("option", { name: new RegExp(`^${option}`) }));
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_FILTERS, ...expected });
  });

  it("offers Clear filters only once something narrows the list, search included", () => {
    const { unmount } = renderBar();
    expect(screen.queryByRole("button", { name: /Clear filters/ })).not.toBeInTheDocument();
    unmount();
    renderBar({ ...DEFAULT_FILTERS, q: "login" });
    expect(screen.getByRole("button", { name: /Clear filters/ })).toBeInTheDocument();
  });

  it("filters by branch as you type", async () => {
    const { user, onChange } = renderBar();
    await user.type(screen.getByRole("textbox", { name: "Filter by branch" }), "dev");
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_FILTERS, branch: "dev" });
  });

  it("empties the branch box when the filters are cleared after typing", async () => {
    // A parent that owns the filters, as the dashboard does, so typed text round-trips through props.
    function Harness() {
      const [filters, setFilters] = useState(DEFAULT_FILTERS);
      return <FilterBar filters={filters} facets={facets} onChange={setFilters} />;
    }
    const { user } = renderWithClient(<Harness />);
    const box = screen.getByRole("textbox", { name: "Filter by branch" });
    await user.type(box, "dev");
    expect(box).toHaveValue("dev");
    await user.click(screen.getByRole("button", { name: /Clear filters/ }));
    expect(box).toHaveValue("");
  });

  it("filters by age in whole days within limits, and clears it", async () => {
    const { user, onChange, unmount } = renderBar();
    await user.click(screen.getByRole("button", { name: "Age" }));
    // Controlled inputs: set whole values, as the parent would re-render with each one.
    fireEvent.change(screen.getByLabelText("Min days"), { target: { value: "7" } });
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_FILTERS, ageMin: 7, ageMax: undefined });
    fireEvent.change(screen.getByLabelText("Max days"), { target: { value: "99999" } });
    expect(onChange.mock.lastCall![0].ageMax).toBe(3650);
    fireEvent.change(screen.getByLabelText("Max days"), { target: { value: "2.9" } });
    expect(onChange.mock.lastCall![0].ageMax).toBe(2);

    expect(screen.queryByRole("button", { name: "Clear age" })).not.toBeInTheDocument();
    unmount();

    const active = renderBar({ ...DEFAULT_FILTERS, ageMin: 7, ageMax: 30 });
    expect(screen.getByRole("button", { name: /^Age/ })).toHaveTextContent("7–30d");
    await active.user.click(screen.getByRole("button", { name: /^Age/ }));
    await active.user.click(screen.getByRole("button", { name: "Clear age" }));
    expect(active.onChange).toHaveBeenLastCalledWith({ ...DEFAULT_FILTERS, ageMin: undefined, ageMax: undefined });
  });

  it("includes or hides drafts and bot PRs", async () => {
    const { user, onChange } = renderBar();
    await user.click(screen.getByRole("combobox", { name: "Drafts" }));
    await user.click(await screen.findByRole("option", { name: "Hide drafts" }));
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_FILTERS, draft: "exclude" });
    await user.click(screen.getByRole("combobox", { name: "Bots" }));
    await user.click(await screen.findByRole("option", { name: "Bot PRs only" }));
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_FILTERS, bots: "only" });
  });

  it("clears every filter but keeps the view", async () => {
    const { user, onChange } = renderBar({ ...DEFAULT_FILTERS, view: "drafts", branch: "dev", ci: ["FAILURE"], q: "login" });
    await user.click(screen.getByRole("button", { name: /Clear/ }));
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_FILTERS, view: "drafts" });
  });
});
