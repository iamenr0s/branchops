import { expect, test } from "@playwright/test";

// The demo store is shared by all tests in the process, so these tests only touch settings that do not
// change dashboard counts (favourite, group) and restore them afterwards.
test.describe("demo settings", () => {
  test("accounts page shows the simulated identity and its organisations", async ({ page }) => {
    await page.goto("/settings/accounts");
    await expect(page.getByRole("heading", { name: "Accounts" })).toBeVisible();
    const account = page.getByRole("region", { name: /GitHub account/ });
    await expect(account.getByText("Simulated")).toBeVisible();
    await expect(account.getByRole("link", { name: "View pull requests" })).toHaveCount(3);
    await page.getByRole("button", { name: "Rediscover repositories" }).click();
    await expect(page.getByText(/Found \d+ repositories/)).toBeVisible();
    await expect(page.getByText("Simulated: demo data only.")).toBeVisible();
  });

  test("favouriting a repository adds it to the sidebar", async ({ page }) => {
    await page.goto("/settings/repositories");
    const sidebar = page.getByRole("navigation", { name: "Main" }).first();
    const add = page.getByRole("button", { name: "Add acme-corp/design-system to favourites" });
    await add.click();
    await expect(page.getByText("acme-corp/design-system updated")).toBeVisible();
    await expect(sidebar.getByRole("link", { name: "acme-corp/design-system" })).toBeVisible();
    await page.getByRole("button", { name: "Remove acme-corp/design-system from favourites" }).click();
    await expect(sidebar.getByRole("link", { name: "acme-corp/design-system" })).toHaveCount(0);
  });

  test("organisation switcher filters the dashboard", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("navigation", { name: "Main" }).first().getByRole("link", { name: "Nimbus Labs" }).click();
    await expect(page).toHaveURL(/org=nimbus-labs/);
    await expect(page.locator("tbody tr").first()).toBeVisible();
    await expect(page.locator("tbody tr", { hasText: "acme-corp" })).toHaveCount(0);
  });
});
