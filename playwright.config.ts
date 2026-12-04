import { defineConfig, devices } from "@playwright/test";
import { AUTH_FILE } from "./tests/e2e/admin";

const PORT = Number(process.env.E2E_PORT ?? 3000);

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    {
      name: "chromium",
      testIgnore: /auth\.(setup|spec)\.ts|admin-account\.spec\.ts/,
      dependencies: ["setup"],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1600, height: 1000 }, storageState: AUTH_FILE },
    },
    // Without the saved session: checks the admin login gate itself.
    { name: "anonymous", testMatch: /auth\.spec\.ts/, dependencies: ["setup"], use: { ...devices["Desktop Chrome"] } },
    // Last: changing the admin password or MFA signs out the session the other projects share.
    {
      name: "admin-account",
      testMatch: /admin-account\.spec\.ts/,
      dependencies: ["chromium", "anonymous"],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1600, height: 1000 } },
    },
  ],
  webServer: {
    command: process.env.CI ? `pnpm start --port ${PORT}` : `pnpm dev --port ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: !process.env.CI,
    // A fixed, test-only key so two-step verification can be turned on in the e2e run. ggignore: not a real secret
    env: { DEMO_MODE: "true", ENCRYPTION_KEYS: "e2e:eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHg=" },
    timeout: 120_000,
  },
});
