import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { FilterBar } from "@/components/filters/filter-bar";
import { getFacets } from "@/lib/filters/facets";
import { DEFAULT_FILTERS, type FilterState } from "@/lib/validation/filters";
import type { PullRequest } from "@/types/pr";
import { prFixture } from "../fixtures/detail";
import { renderWithClient } from "./render";

const rows: PullRequest[] = [
  prFixture({ id: "acme/web#1", number: 1, title: "Approved, no checks", ciStatus: "NONE", reviewDecision: "APPROVED" }),
  prFixture({
    id: "acme/web#2", number: 2, title: "Draft with conflicts", isDraft: true, ciStatus: "FAILURE", reviewDecision: "CHANGES_REQUESTED",
    mergeable: "CONFLICTING", unresolvedThreads: 3, additions: 120, deletions: 7, headRef: "feature/long-branch-name", baseRef: "develop",
    labels: [{ name: "bug", color: "d73a4a" }, { name: "ui", color: "0e8a16" }, { name: "p1", color: "b60205" }],
  }),
  prFixture({ id: "acme/web#3", number: 3, title: "Still checking", ciStatus: "PENDING", reviewDecision: "REVIEW_REQUIRED", mergeable: "UNKNOWN" }),
];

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

  it("unticks a chosen value, and clears every value of one picker", async () => {
    const { user, onChange } = renderBar({ ...DEFAULT_FILTERS, labels: ["bug", "ui"] });
    await user.click(screen.getByRole("button", { name: /^Label/ }));
    await user.click(await screen.findByRole("option", { name: /^bug/ }));
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_FILTERS, labels: ["ui"] });
    await user.click(screen.getByRole("button", { name: "Clear label" }));
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_FILTERS, labels: [] });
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

  it("summarises an open-ended age range, and treats empty or negative days as no limit or zero", async () => {
    const { unmount } = renderBar({ ...DEFAULT_FILTERS, ageMax: 14 });
    expect(screen.getByRole("button", { name: /^Age/ })).toHaveTextContent("0–14d");
    unmount();
    const { user, onChange } = renderBar({ ...DEFAULT_FILTERS, ageMin: 3 });
    expect(screen.getByRole("button", { name: /^Age/ })).toHaveTextContent("3–∞d");
    await user.click(screen.getByRole("button", { name: /^Age/ }));
    fireEvent.change(screen.getByLabelText("Min days"), { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_FILTERS, ageMin: undefined, ageMax: undefined });
    fireEvent.change(screen.getByLabelText("Max days"), { target: { value: "-5" } });
    expect(onChange.mock.lastCall![0]).toMatchObject({ ageMin: 3, ageMax: 0 });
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
