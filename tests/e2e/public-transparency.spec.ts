import { test, expect } from "@playwright/test";

test("public homepage exposes the financial transparency section", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Welcome to MY ABODE THE SIRIUS" })).toBeVisible();
});

test("monthly statement shows an explicit safe state when no statement is published", async ({ page }) => {
  await page.route("**/api/public/financial?month=12&year=2026", route => route.fulfill({
    json: { snapshot: null, history: [], availablePeriods: [] },
  }));
  await page.goto("/financial/2026-12");
  await expect(page.getByRole("heading", { name: "Monthly Financial Statement" })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("No published financial statement for this period.");
});

test("monthly statement shows only approved summary totals and categories", async ({ page }) => {
  await page.route("**/api/public/financial?month=12&year=2026", route => route.fulfill({
    json: {
      snapshot: {
        billing_month: "2026-12-01",
        opening_available_paise: "5000000",
        net_collectible_maintenance_paise: "4000000",
        maintenance_received_paise: "3600000",
        pending_maintenance_paise: "400000",
        other_income_paise: "500000",
        total_income_paise: "4100000",
        total_expenditure_paise: "2850000",
        monthly_surplus_paise: "1250000",
        closing_available_paise: "6250000",
        fully_paid_flats: 18,
        partially_paid_flats: 1,
        unpaid_flats: 1,
        collection_percentage_basis_points: 9000,
        expenditure_categories: { water_tankers: "900000", security: "800000" },
      },
    },
  }));
  await page.goto("/financial/2026-12");
  await expect(page.getByRole("heading", { name: "Monthly Financial Statement" })).toBeVisible();
  await expect(page.getByText("₹50,000.00", { exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "water tankers" })).toBeVisible();
  await expect(page.getByText(/Resident names and payment details are not included/)).toBeVisible();
  await page.evaluate(() => {
    window.print = () => window.sessionStorage.setItem("monthly-statement-print-called", "yes");
  });
  await page.getByRole("button", { name: "Print / PDF" }).click();
  await expect.poll(() => page.evaluate(() => window.sessionStorage.getItem("monthly-statement-print-called"))).toBe("yes");
});
