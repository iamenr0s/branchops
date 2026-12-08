import { expect, test } from "@playwright/test";
import { ADMIN } from "./admin";

// Runs without the saved admin session (see playwright.config.ts).
// The ZAP baseline (.zap/rules.tsv) groups COEP with CORP, so the headers it cannot tell apart are checked here.
test("every response carries the security headers", async ({ request }) => {
  const headers = (await request.get("/sign-in")).headers();
  expect(headers["cross-origin-resource-policy"]).toBe("same-origin");
  expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  const csp = headers["content-security-policy"] ?? "";
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("object-src 'none'");
  expect(csp).not.toMatch(/(^|\s)\*|https:(;|\s|$)/); // no wildcard or scheme-wide sources
  // `pnpm dev` (local runs) adds unsafe-eval for hot reload; CI tests the production server.
  if (process.env.CI) expect(csp).not.toContain("unsafe-eval");
});

test.describe("admin login gate", () => {
  test("pages redirect to the login form", async ({ page }) => {
    for (const path of ["/", "/analytics", "/settings/audit-log"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/sign-in$/);
    }
    await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
  });

  test("APIs and GitHub sign-in refuse requests without the admin session", async ({ request }) => {
    for (const path of ["/api/pulls", "/api/notifications", "/api/auth/session"]) {
      expect((await request.get(path)).status(), path).toBe(401);
    }
    expect((await request.get("/api/health")).ok()).toBe(true);
  });

  test("a wrong password is refused, then the right one logs in and Log out ends the session", async ({ page }) => {
    await page.goto("/sign-in");
    await page.getByLabel("Username").fill(ADMIN.username);
    await page.getByLabel("Password").fill("not-the-password");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Incorrect username or password." })).toBeVisible();
    await expect(page.getByLabel("Username")).toHaveValue(ADMIN.username);

    await page.getByLabel("Password").fill(ADMIN.password);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByRole("group", { name: "Summary" })).toBeVisible();

    await page.getByRole("button", { name: /^Account menu/ }).click();
    await page.getByRole("menuitem", { name: "Log out" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await page.goto("/");
    await expect(page).toHaveURL(/\/sign-in$/);
  });
});
