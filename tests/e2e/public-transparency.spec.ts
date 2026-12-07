import { test, expect } from "@playwright/test";

test("public homepage exposes the financial transparency section", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Our Home. Our Community." })).toBeVisible();
});

test("expenditure details page renders a safe empty state anonymously", async ({ page }) => {
  await page.goto("/financial/2026-12");
  await expect(page.getByRole("heading", { name: "Approved expenditure report" })).toBeVisible();
  await expect(page.getByText("No approved expenditure details")).toBeVisible();
});
