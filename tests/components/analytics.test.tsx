import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnalyticsDashboard } from "@/components/analytics/analytics-dashboard";
import { METRIC_DEFINITIONS } from "@/lib/analytics/definitions";
import { generateDemoData } from "@/lib/demo/generator";
import { DEFAULT_SCORING_RULES } from "@/lib/scoring/score";
import type { PullsPayload } from "@/types/pr";
import { prFixture } from "../fixtures/detail";
import { renderWithClient } from "./render";

const NOW = new Date("2026-11-25T12:00:00Z");
const demo = generateDemoData(NOW);
let payload: PullsPayload;
let status: number;

beforeEach(() => {
  payload = { mode: "demo", ...demo, savedViews: [], scoring: DEFAULT_SCORING_RULES, fetchedAt: NOW.toISOString() };
  status = 200;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(status === 200 ? payload : { error: "GitHub data could not be loaded" }), { status })),
  );
});
afterEach(() => vi.unstubAllGlobals());

async function renderAnalytics() {
  const view = renderWithClient(<AnalyticsDashboard />);
  await screen.findByRole("group", { name: "Date range" });
  return view;
}
const section = (title: string) => screen.getByRole("region", { name: title });
const headline = (title: string) => section(title).querySelector(".text-xl")!.textContent!;
/** Numbers in a table column, by header name. */
function column(table: HTMLElement, header: string): number[] {
  const index = within(table).getAllByRole("columnheader").findIndex((h) => h.textContent === header);
  return within(table).getAllByRole("row").slice(1).map((r) => Number(within(r).getAllByRole("cell")[index]!.textContent));
}
/** Values a bar chart exposes to screen readers ("label: value"). */
const bars = (name: string) => within(screen.getByRole("list", { name })).getAllByRole("listitem").map((li) => Number(li.querySelector(".sr-only")!.textContent!.split(": ").at(-1)));
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
// A date picker delivers one complete value; typing key by key into a jsdom date input passes through invalid values.
const pickDate = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("AnalyticsDashboard", () => {
  it("shows a loading state, then every metric with how it is calculated", async () => {
    renderWithClient(<AnalyticsDashboard />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading analytics…");
    await screen.findByRole("group", { name: "Date range" });
    for (const { title, definition } of Object.values(METRIC_DEFINITIONS)) {
      const region = section(title);
      expect(within(region).getByText(definition)).toBeInTheDocument();
    }
    expect(screen.getByText("Demo data: generated PRs covering the last 90 days.")).toBeInTheDocument();
  });

  it("agrees with itself: merged total, per-repository merges and the throughput chart", async () => {
    await renderAnalytics();
    const merged = Number(headline("PR throughput").match(/^(\d+) merged$/)![1]);
    expect(merged).toBeGreaterThan(0);
    expect(sum(column(within(section("PR activity by repository")).getByRole("table"), "Merged"))).toBe(merged);
    expect(sum(bars("PRs merged per day"))).toBe(merged);
  });

  it("agrees with itself: overall CI failures and the per-repository rates", async () => {
    await renderAnalytics();
    const [, failing, concluded] = section("CI failure rate").textContent!.match(/(\d+) of (\d+) PRs failing/)!;
    const byRepo = within(section("CI failure rate by repository")).getByRole("table");
    expect(sum(column(byRepo, "Failing"))).toBe(Number(failing));
    expect(sum(column(byRepo, "Concluded"))).toBe(Number(concluded));
  });

  it("switches range presets, using weekly buckets for long ranges", async () => {
    const { user } = await renderAnalytics();
    expect(screen.getByRole("button", { name: "Last 30 days" })).toHaveAttribute("aria-pressed", "true");
    const merged30 = Number(headline("PR throughput").split(" ")[0]);
    await user.click(screen.getByRole("button", { name: "Last 7 days" }));
    expect(screen.getByText(/^19 Nov 2026 – 25 Nov 2026 · all repositories$/)).toBeInTheDocument();
    expect(bars("PRs merged per day")).toHaveLength(7);
    expect(Number(headline("PR throughput").split(" ")[0])).toBeLessThanOrEqual(merged30);
    await user.click(screen.getByRole("button", { name: "Last 90 days" }));
    expect(screen.getByRole("list", { name: "PRs merged per week" })).toBeInTheDocument();
  });

  it("filters by repository", async () => {
    const { user } = await renderAnalytics();
    const repo = demo.repositories.find((r) => r.included)!.fullName;
    await user.click(screen.getByRole("button", { name: "Repository" }));
    await user.click(await screen.findByRole("option", { name: new RegExp(`^${repo}`) }));
    await user.keyboard("{Escape}");
    expect(screen.getByText(new RegExp(`· ${repo}$`))).toBeInTheDocument();
    const table = within(section("PR activity by repository")).getByRole("table");
    expect(within(table).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0]!.textContent)).toEqual([repo]);
  });

  it("refuses a custom range that ends before it starts", async () => {
    await renderAnalytics();
    pickDate("From date", "2026-11-20");
    expect(screen.getByRole("button", { name: "Last 30 days" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText(/^20 Nov 2026 – 25 Nov 2026/)).toBeInTheDocument();
    pickDate("To date", "2026-11-10");
    expect(screen.getByRole("alert")).toHaveTextContent("The start date must be on or before the end date.");
  });

  it("explains an empty range and resets the filters", async () => {
    payload.pullRequests = demo.pullRequests.filter((p) => p.state === "MERGED" && Date.parse(p.mergedAt!) > Date.parse("2026-11-01"));
    const { user } = await renderAnalytics();
    pickDate("From date", "2026-01-01");
    pickDate("To date", "2026-02-01");
    expect(screen.getByText("No pull requests match")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(screen.getByRole("button", { name: "Last 30 days" })).toHaveAttribute("aria-pressed", "true");
    expect(section("PR throughput")).toBeInTheDocument();
  });

  it("says when there are no pull requests at all", async () => {
    payload.pullRequests = [];
    await renderAnalytics();
    expect(screen.getByText("No pull requests yet")).toBeInTheDocument();
  });

  it("shows a dash for metrics with no samples, and says when no checks concluded", async () => {
    payload.pullRequests = [prFixture({ repoFullName: demo.repositories[0]!.fullName, createdAt: "2026-11-20T10:00:00Z", firstReviewAt: null, ciStatus: "NONE" })];
    await renderAnalytics();
    expect(headline("Average time to merge")).toBe("—");
    expect(section("Average time to merge")).toHaveTextContent("Median — · 0 PRs");
    expect(headline("Average time to first review")).toBe("—");
    expect(headline("CI failure rate")).toBe("—");
    expect(section("CI failure rate by repository")).toHaveTextContent("No concluded checks in this range.");
  });

  it("shows short durations in minutes and hours, a single sample, and counts selected repositories", async () => {
    const [a, b] = demo.repositories.filter((r) => r.included);
    const created = "2026-11-20T10:00:00Z";
    payload.pullRequests = [
      prFixture({ id: "1", repoFullName: a!.fullName, createdAt: created, firstReviewAt: "2026-11-20T10:30:00Z", mergedAt: "2026-11-20T13:00:00Z", state: "MERGED", ciStatus: "SUCCESS" }),
      prFixture({ id: "2", repoFullName: b!.fullName, createdAt: created, firstReviewAt: null, ciStatus: "NONE" }),
    ];
    const { user } = await renderAnalytics();
    expect(headline("Average time to merge")).toBe("3.0 h");
    expect(headline("Average time to first review")).toBe("30 min");
    expect(section("Average time to first review")).toHaveTextContent("1 PR");
    expect(section("Average time to first review")).not.toHaveTextContent("1 PRs");
    expect(headline("CI failure rate")).toBe("0%");
    await user.click(screen.getByRole("button", { name: "Repository" }));
    for (const repo of [a!, b!]) await user.click(await screen.findByRole("option", { name: new RegExp(`^${repo.fullName}`) }));
    await user.keyboard("{Escape}");
    expect(screen.getByText(/· 2 repositories$/)).toBeInTheDocument();
  });

  it("keeps the last data when a refresh fails, says so, and retries", async () => {
    const { user, queryClient } = await renderAnalytics();
    status = 502;
    await queryClient.refetchQueries();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The last refresh failed (GitHub data could not be loaded). Showing data from");
    expect(section("PR throughput")).toBeInTheDocument();
    status = 200;
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("shows a load error with retry", async () => {
    status = 502;
    const { user } = renderWithClient(<AnalyticsDashboard />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Analytics could not be loaded");
    status = 200;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("group", { name: "Date range" })).toBeInTheDocument());
  });
});
