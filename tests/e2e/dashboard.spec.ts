import { expect, test, type Page } from "@playwright/test";

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  return errors;
}

test.describe("demo dashboard", () => {
  test("renders summary cards, table and demo banner without errors", async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto("/");
    await expect(page.getByRole("status").filter({ hasText: "Demo mode" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Summary" }).getByRole("button")).toHaveCount(10);
    await expect(page.locator("tbody tr").first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("clicking a summary card filters the table and updates the URL", async ({ page }) => {
    await page.goto("/");
    const card = page.getByRole("group", { name: "Summary" }).getByRole("button", { name: /Failed checks/ });
    const count = Number(await card.getByText(/^\d+$/).textContent());
    await card.click();
    await expect(page).toHaveURL(/view=failed-checks/);
    await expect(card).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("tbody tr")).toHaveCount(count);
    await expect(page.locator("tbody").getByText("Failing", { exact: true })).toHaveCount(count);
  });

  test("search filters instantly and shows an empty state", async ({ page }) => {
    await page.goto("/");
    // The "/" hotkey only exists after hydration, so retry until it focuses the search box.
    await expect(async () => {
      await page.keyboard.press("/");
      await expect(page.locator("#global-search")).toBeFocused({ timeout: 500 });
    }).toPass();
    await page.keyboard.type("no-such-pull-request");
    await expect(page.getByText("No pull requests match these filters")).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).first().click();
    await expect(page.locator("tbody tr").first()).toBeVisible();
    await expect(page).not.toHaveURL(/q=/);
  });

  test("advanced filter narrows by organisation", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Organisation" }).click();
    await page.getByRole("option", { name: "nimbus-labs" }).click();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/org=nimbus-labs/);
    const repos = await page.locator("tbody tr td:nth-child(2)").allTextContents();
    expect(repos.length).toBeGreaterThan(0);
    expect(repos.every((r) => r.startsWith("nimbus-labs/"))).toBe(true);
  });

  test("grouping, sorting, density and selection work", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("combobox", { name: "Group by" }).click();
    await page.getByRole("option", { name: "Group: Organisation" }).click();
    await expect(page.getByRole("button", { name: /^acme-corp \d+$/ })).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("combobox", { name: "Group by" }).click();
    await page.getByRole("option", { name: "No grouping" }).click();

    await page.getByRole("button", { name: "Pull request", exact: true }).click();
    await expect(page.getByRole("columnheader", { name: /Pull request/ })).toHaveAttribute("aria-sort", "ascending");

    await page.getByRole("button", { name: /Density: compact/ }).click();
    await expect(page.getByRole("button", { name: /Density: comfortable/ })).toBeVisible();

    await page.getByRole("checkbox", { name: "Select all on this page" }).click();
    await expect(page.getByRole("region", { name: "Selection" })).toContainText("25 selected");
  });

  test("refreshing keeps the current page", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Next page" }).click();
    await expect(page.getByText(/^Page 2 of/)).toBeVisible();
    await page.getByRole("button", { name: "Refresh data (R)" }).click();
    await expect(page.getByText("Pull requests refreshed")).toBeVisible();
    await expect(page.getByText(/^Page 2 of/)).toBeVisible();
  });

  test("command palette navigates to a view", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByPlaceholder("Type a command or search…").fill("Stale pull requests");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/view=stale/);
  });

  test("predefined views are reachable from the sidebar", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /Needs my review/ }).click();
    await expect(page).toHaveURL(/view=needs-my-review/);
    await expect(page.getByRole("heading", { name: /Needs my review/ })).toBeVisible();
  });
});
