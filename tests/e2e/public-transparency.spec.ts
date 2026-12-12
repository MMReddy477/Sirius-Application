import { test, expect } from "@playwright/test";

test("public homepage exposes the financial transparency section", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Welcome to MY ABODE THE SIRIUS" })).toBeVisible();
});

test("live expenditure page renders a safe empty state anonymously", async ({ page }) => {
  await page.goto("/financial/2026-12");
  await expect(page.getByRole("heading", { name: "Live expenditure report" })).toBeVisible();
  await expect(page.getByText("No expenses recorded")).toBeVisible();
});
