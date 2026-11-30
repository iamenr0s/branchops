import { expect, test } from "@playwright/test";

test.describe("bulk operations, saved views, prioritisation and notifications (demo)", () => {
  test("bulk approve shows eligibility, runs and reports per-PR results as simulated", async ({ page }) => {
    await page.goto("/?view=awaiting-review");
    const rows = page.locator("tbody tr");
    await expect(rows.first()).toBeVisible();
    for (const i of [0, 1, 2]) await rows.nth(i).getByRole("checkbox").click();
    await page.getByRole("button", { name: "Bulk actions" }).click();
    await page.getByRole("menuitem", { name: /Approve eligible pull requests/ }).click();
    const dialog = page.getByRole("dialog", { name: "Approve eligible pull requests" });
    await expect(dialog.getByText("Simulated: nothing is sent to GitHub.", { exact: false })).toBeVisible();
    await expect(dialog.getByRole("list", { name: "Affected pull requests" }).getByRole("listitem")).toHaveCount(3);
    const run = dialog.getByRole("button", { name: /^Approve \d+ pull request/ });
    if (await run.isEnabled()) {
      await run.click();
      await expect(dialog.getByRole("list", { name: "Results" })).toBeVisible();
      await expect(dialog.getByRole("list", { name: "Results" }).getByRole("listitem")).toHaveCount(3);
      await dialog.getByRole("button", { name: "Done" }).click();
    } else {
      await dialog.getByRole("button", { name: "Cancel" }).click();
    }
    await expect(dialog).toHaveCount(0);
  });

  test("save a view, find it in the sidebar, then delete it", async ({ page }) => {
    const name = `Failing ${Date.now()}`;
    await page.goto("/?view=failed-checks");
    await expect(page.locator("tbody tr").first()).toBeVisible();
    const dialog = page.getByRole("dialog", { name: "Save view" });
    // Rows are server-rendered before hydration; a click in that window is lost, so retry until the dialog opens.
    await expect(async () => {
      await page.getByRole("button", { name: "Save view" }).click();
      await expect(dialog).toBeVisible({ timeout: 1000 });
    }).toPass();
    await dialog.getByLabel("Name").fill(name);
    await page.getByRole("dialog").getByRole("button", { name: "Save view" }).click();
    await expect(page).toHaveURL(/sv=/);
    const link = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: new RegExp(name) });
    await expect(link).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { level: 1, name: new RegExp(name) })).toBeVisible();

    await page.goto("/settings/views");
    await page.getByRole("button", { name: `Delete saved view ${name}` }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete view" }).click();
    await expect(page.getByRole("button", { name: `Delete saved view ${name}` })).toHaveCount(0);
  });

  test("priority column explains its score and category grouping works", async ({ page }) => {
    await page.goto("/");
    const score = page.locator("tbody tr").first().getByRole("button", { name: /^Priority \d+, show breakdown$/ });
    await score.focus();
    await expect(page.getByRole("tooltip")).toContainText("Priority");
    await page.getByRole("combobox", { name: "Group by" }).click();
    await page.getByRole("option", { name: "Group: Category" }).click();
    await expect(page.getByRole("button", { name: /^(Needs your attention|Waiting on someone else|Ready to merge|Failing checks) \d+$/ }).first()).toBeVisible();
    await page.getByRole("combobox", { name: "Group by" }).click();
    await page.getByRole("option", { name: "No grouping" }).click();
  });

  test("notification centre lists demo notifications and preferences page loads", async ({ page }) => {
    await page.goto("/notifications");
    await expect(page.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();
    await expect(page.getByRole("list", { name: "Notifications" }).getByRole("listitem").first()).toBeVisible();
    await page.goto("/settings/notifications");
    await expect(page.getByRole("table", { name: "Notification channels per event" })).toBeVisible();
    await page.getByLabel("Slack webhook URL").fill("http://example.com/hook");
    await page.getByRole("button", { name: "Connect" }).first().click();
    await expect(page.getByText(/not completed/)).toBeVisible();
  });
});
