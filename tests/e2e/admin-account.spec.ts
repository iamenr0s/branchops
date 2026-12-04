import { expect, test, type Page } from "@playwright/test";
import { totpCode } from "../../src/lib/auth/totp";
import { ADMIN } from "./admin";

// Runs after every other spec (see playwright.config.ts): changing the password or MFA signs out other sessions.
// It leaves the admin as it found it: same password, two-step verification off.
test.describe.configure({ mode: "serial" });

async function logIn(page: Page, password = ADMIN.password) {
  await page.goto("/sign-in");
  await page.getByLabel("Username").fill(ADMIN.username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  // Done once the dashboard or, with two-step verification on, the code step shows.
  await expect(page.getByRole("group", { name: "Summary" }).or(page.getByLabel("Verification code"))).toBeVisible();
}

test("change the password, then change it back", async ({ page }) => {
  const temporary = `${ADMIN.password}-changed`;
  await logIn(page);
  await page.goto("/settings/admin");
  for (const [from, to] of [[ADMIN.password, temporary], [temporary, ADMIN.password]] as const) {
    await page.getByLabel("Current password").first().fill(from);
    await page.getByLabel("New password", { exact: true }).fill(to);
    await page.getByLabel("Confirm new password").fill(to);
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByText("Password changed. Other sessions were logged out.").last()).toBeVisible();
  }
});

test("two-step verification: turn on, log in with a recovery code, turn off", async ({ page }) => {
  await logIn(page);
  await page.goto("/settings/admin");
  const mfa = page.getByRole("region", { name: "Two-step verification" });

  await mfa.getByLabel("Current password").fill(ADMIN.password);
  await mfa.getByRole("button", { name: "Set up two-step verification" }).click();
  const secret = (await mfa.getByLabel("Authenticator secret").innerText()).replace(/\s/g, "");
  await mfa.getByLabel("Code from the app").fill(totpCode(secret));
  await mfa.getByRole("button", { name: "Turn on" }).click();
  const codeItems = mfa.getByRole("list", { name: "Recovery codes" }).getByRole("listitem");
  await expect(codeItems).toHaveCount(10);
  const codes = await codeItems.allInnerTexts();
  await mfa.getByRole("button", { name: "I've saved them" }).click();
  await expect(mfa.getByText("10 of 10 recovery codes left.")).toBeVisible();

  // Log out, then the password alone is not enough.
  await page.getByRole("button", { name: "Log out" }).click();
  await logIn(page);
  await expect(page.getByLabel("Verification code")).toBeVisible();
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.getByLabel("Verification code").fill("000000");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "That code is not valid." })).toBeVisible();
  await page.getByLabel("Verification code").fill(codes[0]!);
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("group", { name: "Summary" })).toBeVisible();

  // Turn it off again; the enrolment code's time step is used up, so take the next one (one step of drift is allowed).
  await page.goto("/settings/admin");
  await expect(mfa.getByText("9 of 10 recovery codes left.")).toBeVisible();
  await mfa.getByLabel("Current password").fill(ADMIN.password);
  await mfa.getByLabel("Verification or recovery code").fill(totpCode(secret, Date.now() + 30_000));
  await mfa.getByRole("button", { name: "Turn off two-step verification" }).click();
  await expect(mfa.getByText(/^Off\./)).toBeVisible();
});
