import { expect, test as setup } from "@playwright/test";
import { ADMIN, AUTH_FILE } from "./admin";

// Creates the admin on a fresh database, or logs in to an existing one, and saves the session for the other specs.
setup("log in as the instance admin", async ({ page }) => {
  await page.goto("/sign-in");
  const create = page.getByRole("button", { name: "Create admin account" });
  const login = page.getByRole("button", { name: "Log in" });
  await expect(create.or(login)).toBeVisible();
  await page.getByLabel(/username/i).fill(ADMIN.username);
  if (await create.isVisible()) {
    await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
    await page.getByLabel("Confirm password").fill(ADMIN.password);
    await create.click();
  } else {
    await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
    await login.click();
  }
  await expect(page.getByRole("group", { name: "Summary" })).toBeVisible();
  await page.context().storageState({ path: AUTH_FILE });
});
