import { expect, test, type Page } from "@playwright/test";

/** The detail panel (the sidebar is a complementary landmark too). */
const detailPanel = (page: Page) => page.getByRole("complementary").filter({ has: page.getByRole("toolbar", { name: "Pull request actions" }) });

async function firstOpenPr(page: Page, repo: string): Promise<string> {
  const res = await page.request.get("/api/pulls");
  const data = (await res.json()) as { pullRequests: Array<{ id: string; state: string; repoFullName: string }> };
  return data.pullRequests.find((p) => p.state === "OPEN" && p.repoFullName === repo)!.id;
}

test.describe("PR detail panel (demo)", () => {
  test("opens from the table, is deep-linkable and closes with Escape", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/");
    const title = page.locator("tbody tr").first().getByRole("button").filter({ hasNotText: /^$/ }).first();
    const name = (await title.textContent())!;
    await title.click();
    await expect(page).toHaveURL(/[?&]pr=/);
    const panel = page.getByRole("complementary", { name });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("toolbar", { name: "Pull request actions" })).toBeVisible();
    await expect(panel.getByText("Merge requirements")).toBeVisible();

    await page.reload();
    await expect(page.getByRole("complementary", { name })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("complementary", { name })).toHaveCount(0);
    await expect(page).not.toHaveURL(/[?&]pr=/);
    expect(errors).toEqual([]);
  });

  test("files tab lazy-loads highlighted diffs; tabs render", async ({ page }) => {
    const id = await firstOpenPr(page, "acme-corp/web-app");
    await page.goto(`/?pr=${encodeURIComponent(id)}`);
    const panel = detailPanel(page);
    await panel.getByRole("tab", { name: /Files/ }).click();
    await expect(panel.getByRole("table", { name: /Diff of/ }).first()).toBeVisible();
    await expect(panel.locator(".hljs-keyword, .hljs-string, .hljs-title").first()).toBeVisible();
    for (const tab of ["Conversation", "Commits", "Checks", "Timeline"]) {
      await panel.getByRole("tab", { name: new RegExp(tab) }).click();
      await expect(panel.getByRole("tabpanel")).toBeVisible();
    }
  });

  test("adding a comment is simulated and appears in the conversation", async ({ page }) => {
    const id = await firstOpenPr(page, "acme-corp/api-gateway");
    await page.goto(`/?pr=${encodeURIComponent(id)}`);
    const panel = detailPanel(page);
    await panel.getByRole("tab", { name: /Conversation/ }).click();
    const text = `e2e comment ${Date.now()}`;
    await panel.getByRole("textbox", { name: "Add a comment" }).fill(text);
    await panel.getByRole("button", { name: "Comment", exact: true }).click();
    await expect(page.getByText("Simulated: nothing was sent to GitHub.")).toBeVisible();
    await expect(panel.getByText(text)).toBeVisible();
  });

  test("merge is disabled with an explanation on a merge-queue branch", async ({ page }) => {
    const id = await firstOpenPr(page, "nimbus-labs/infra");
    await page.goto(`/?pr=${encodeURIComponent(id)}`);
    const merge = detailPanel(page).getByRole("toolbar").getByRole("button", { name: /Merge|merge commit/ }).last();
    await expect(merge).toHaveAttribute("aria-disabled", "true");
    await expect(merge).toHaveAccessibleDescription(/merge queue/);
  });
});

test.describe("PR detail panel keyboard behaviour", () => {
  test("Escape closes an open dialog first, not the panel; Escape in a text field keeps the draft", async ({ page }) => {
    const id = await firstOpenPr(page, "acme-corp/api-gateway");
    await page.goto(`/?pr=${encodeURIComponent(id)}`);
    const panel = detailPanel(page);
    await panel.getByRole("button", { name: "Review", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Submit review" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(panel).toBeVisible();

    await panel.getByRole("tab", { name: /Conversation/ }).click();
    const box = panel.getByRole("textbox", { name: "Add a comment" });
    await box.fill("draft text");
    await page.keyboard.press("Escape");
    await expect(panel).toBeVisible();
    await expect(box).toHaveValue("draft text");
  });

  test("closing returns focus to the row that opened the panel", async ({ page }) => {
    await page.goto("/");
    const opener = page.locator("tbody tr").nth(2).locator("td button[aria-current], td button").filter({ hasText: /\w/ }).first();
    await opener.click();
    await expect(detailPanel(page)).toBeVisible();
    await page.getByRole("button", { name: "Close details (Esc)" }).click();
    await expect(opener).toBeFocused();
  });
});
