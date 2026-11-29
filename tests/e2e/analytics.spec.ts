import { expect, test } from "@playwright/test";

test.describe("analytics (demo)", () => {
  test("shows every metric with its definition", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("navigation", { name: "Main" }).first().getByRole("link", { name: "Analytics" }).click();
    await expect(page).toHaveURL(/\/analytics$/);
    await expect(page.getByRole("heading", { name: "Analytics", level: 1 })).toBeVisible();
    for (const title of [
      "Average time to merge",
      "Average time to first review",
      "Review turnaround",
      "CI failure rate",
      "PR throughput",
      "Open PR trend",
      "Stale PR trend",
      "PR age distribution",
      "PR activity by repository",
      "CI failure rate by repository",
    ]) {
      await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    }
    const merge = page.getByRole("region", { name: "Average time to merge" });
    await expect(merge.getByText(/Mean of \(merged at − created at\)/)).toBeVisible();
    await expect(merge.getByText(/\d+ PRs?$/)).toBeVisible();
    await expect(page.getByText("Demo data: generated PRs covering the last 90 days.")).toBeVisible();
  });

  test("date range and repository filters change the report", async ({ page }) => {
    await page.goto("/analytics");
    const throughput = page.getByRole("region", { name: "PR throughput" });
    const days = throughput.getByRole("list", { name: /PRs merged per day/ }).getByRole("listitem");
    await expect(days).toHaveCount(30);

    await page.getByRole("button", { name: "Last 7 days" }).click();
    await expect(page.getByRole("button", { name: "Last 7 days" })).toHaveAttribute("aria-pressed", "true");
    await expect(days).toHaveCount(7);

    await page.getByRole("button", { name: "Last 90 days" }).click();
    await expect(throughput.getByRole("list", { name: /PRs merged per week/ }).getByRole("listitem")).toHaveCount(13);

    const activity = page.getByRole("region", { name: "PR activity by repository" });
    const rowsBefore = await activity.getByRole("row").count();
    expect(rowsBefore).toBeGreaterThan(2);
    await page.getByRole("button", { name: "Repository" }).click();
    const option = page.getByRole("option").first();
    const repo = (await option.textContent())!.trim();
    await option.click();
    await page.keyboard.press("Escape");
    await expect(page.getByText(`· ${repo}`, { exact: false })).toBeVisible();
    await expect(activity.getByRole("row")).toHaveCount(2);
  });

  test("custom range rejects an end before the start", async ({ page }) => {
    await page.goto("/analytics");
    await page.getByLabel("From date").fill("2026-01-10");
    await page.getByLabel("To date").fill("2026-01-05");
    await expect(page.getByRole("alert").filter({ hasText: "The start date must be on or before the end date." })).toBeVisible();
  });
});
