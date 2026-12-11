import { expect, test, type Page } from "@playwright/test";
import ExcelJS from "exceljs";

const flatNumbers = Array.from({ length: 5 }, (_, floorIndex) =>
  Array.from({ length: 4 }, (_, flatIndex) => `${5 - floorIndex}0${flatIndex + 1}`),
).flat();

function createMaintenanceRows() {
  return flatNumbers.map(flat => {
    const configured = ["101", "102", "501", "502", "503", "504"].includes(flat);
    const billed = ["101", "501", "502", "503"].includes(flat);
    const status = flat === "501" ? "paid"
      : flat === "502" ? "partial"
        : flat === "503" || flat === "101" ? "unpaid"
          : "not_billed";
    const paidPaise = flat === "501" ? "200000" : flat === "502" ? "80000" : "0";
    return {
      flat,
      flatId: configured ? `00000000-0000-4000-8000-${flat.padStart(12, "0")}` : null,
      floor: Number(flat[0]),
      resident: flat === "101" ? "Fixture Resident" : null,
      phone: null,
      billingMonth: "2026-12",
      billed,
      monthlyRatePaise: "200000",
      expectedPaise: configured ? "200000" : null,
      receivedPaise: paidPaise,
      paidToDatePaise: paidPaise,
      previousPendingPaise: flat === "101" ? "5000" : "0",
      outstandingPaise: flat === "101" ? "205000" : flat === "502" ? "120000" : flat === "503" ? "200000" : "0",
      receivedDate: flat === "501" ? "2026-12-10T05:00:00.000Z"
        : flat === "502" ? "2026-12-10T12:00:00.000Z" : null,
      paymentMode: flat === "501" || flat === "502" ? "upi" : "",
      status,
      pendingPayments: [] as {
        id: string;
        amountPaise: string;
        receivedAt: string;
        paymentMode: string;
        receiptNumber: string;
        createdBy: string;
        transactionReference: string | null;
        remarks: string | null;
      }[],
      verifiedPayments: [] as {
        id: string;
        amountPaise: string;
        receivedAt: string;
        paymentMode: string;
        receiptNumber: string;
        createdBy: string;
        transactionReference: string | null;
        remarks: string | null;
      }[],
    };
  });
}

async function mockMaintenanceApi(page: Page) {
  const rows = createMaintenanceRows();
  const months: string[] = [];
  const userId = "admin-1";
  let apartmentName = "MY ABODE THE SIRIUS";
  let monthlyRatePaise = "200000";
  let billsGenerated = false;
  let submittedReceivedTime = "";
  let submittedReceivedAt = "";
  let submittedReference = "";
  let submittedRemarks = "";
  let submittedProof = false;
  const paymentId = "10000000-0000-4000-8000-000000000101";
  const receiptNumber = "SIR-202612-ABC12345";

  await page.route("**/api/admin/maintenance**", async route => {
    const request = route.request();
    if (request.method() === "GET") {
      const month = new URL(request.url()).searchParams.get("month") ?? "2026-12";
      months.push(month);
      rows.forEach(row => {
        row.billingMonth = month;
        row.monthlyRatePaise = monthlyRatePaise;
        if (!row.billed) row.expectedPaise = monthlyRatePaise;
      });
      return route.fulfill({ json: { month, apartmentName, userId, monthlyMaintenancePaise: monthlyRatePaise, flats: rows } });
    }

    if (request.method() !== "POST") return route.fulfill({ status: 405 });
    const contentType = request.headers()["content-type"] ?? "";
    if (contentType.includes("multipart/form-data")) {
      const payload = request.postData() ?? "";
      const field = (name: string) => new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r\\n]+)`).exec(payload)?.[1] ?? "";
      const flatId = field("flatId");
      const flatNumber = field("flatNumber");
      const receivedDate = field("receivedDate");
      submittedReceivedTime = field("receivedTime");
      submittedReceivedAt = new Date(`${receivedDate}T${submittedReceivedTime}:00+05:30`).toISOString();
      submittedReference = field("reference");
      submittedRemarks = field("remarks");
      submittedProof = payload.includes('filename="payment-proof.pdf"');
      const amountPaise = field("amountPaise");
      const row = rows.find(item => item.flatId === flatId || item.flat === flatNumber);
      if (!row) return route.fulfill({ status: 500 });
      row.receivedDate = submittedReceivedAt;
      row.paymentMode = field("paymentMode");
      const receivedAmount = BigInt(amountPaise);
      const totalReceived = BigInt(row.paidToDatePaise) + receivedAmount;
      const expected = BigInt(row.expectedPaise ?? monthlyRatePaise);
      row.receivedPaise = (BigInt(row.receivedPaise) + receivedAmount).toString();
      row.paidToDatePaise = totalReceived.toString();
      row.outstandingPaise = (BigInt(row.previousPendingPaise) + (expected > totalReceived ? expected - totalReceived : 0n)).toString();
      row.status = totalReceived >= expected ? "paid" : totalReceived > 0n ? "partial" : "unpaid";
      row.pendingPayments = [];
      row.verifiedPayments.push({
        id: paymentId,
        amountPaise,
        receivedAt: submittedReceivedAt,
        paymentMode: row.paymentMode,
        receiptNumber,
        createdBy: "admin-1",
        transactionReference: "test-reference",
        remarks: null,
      });
      return route.fulfill({ status: 201, json: { payment: { id: paymentId, status: "verified" } } });
    }

    const body = request.postDataJSON() as {
      action?: string;
      paymentId?: string;
      flat?: string;
      residentName?: string;
      flatNumber?: string;
      billingMonth?: string;
      confirmText?: string;
    };
      if (body.action === "delete_unverified_payment" && body.paymentId) {
        let deletedPayments = 0;
        rows.forEach(row => {
          const before = row.pendingPayments.length;
          row.pendingPayments = row.pendingPayments.filter(payment => payment.id !== body.paymentId);
          deletedPayments += before - row.pendingPayments.length;
        });
        return route.fulfill({ json: { deletedPayments, deletedBills: 0 } });
      }
      if (body.action === "delete_unpaid_bill" && body.flatNumber) {
        const row = rows.find(item => item.flat === body.flatNumber);
        if (!row || row.paidToDatePaise !== "0") return route.fulfill({ status: 409 });
        row.billed = false;
        row.status = "not_billed";
        row.previousPendingPaise = "0";
        row.outstandingPaise = "0";
        return route.fulfill({ json: { deletedPayments: 0, deletedBills: 1 } });
      }
      if (body.action === "clear_unverified" && body.confirmText === "CLEAR UNVERIFIED MAINTENANCE") {
        let deletedPayments = 0;
        let deletedBills = 0;
        rows.forEach(row => {
          deletedPayments += row.pendingPayments.length;
          row.pendingPayments = [];
          if (row.billed && row.paidToDatePaise === "0") {
            row.billed = false;
            row.status = "not_billed";
            row.previousPendingPaise = "0";
            row.outstandingPaise = "0";
            deletedBills += 1;
          }
        });
        return route.fulfill({ json: { deletedPayments, deletedBills, automaticBillingPaused: true } });
      }
    if (body.action === "update_flat_details" && body.flat && body.residentName) {
      const row = rows.find(item => item.flat === body.flat);
      if (!row) return route.fulfill({ status: 404 });
      row.flatId = row.flatId ?? `00000000-0000-4000-8000-${body.flat.padStart(12, "0")}`;
      row.resident = body.residentName;
      return route.fulfill({ json: { saved: true } });
    }
    if (body.action === "generate_bills") {
      const row = rows.find(item => item.flat === "102");
      let createdCount = 0;
      if (row && !billsGenerated) {
        row.billed = true;
        row.status = "unpaid";
        const monthlyDue = BigInt(row.expectedPaise ?? monthlyRatePaise);
        row.outstandingPaise = (monthlyDue + BigInt(row.previousPendingPaise) - BigInt(row.paidToDatePaise)).toString();
        billsGenerated = true;
        createdCount = 1;
      }
      return route.fulfill({ json: { createdCount } });
    }
    if (body.action === "verify_payment" && body.paymentId) {
      const row = rows.find(item => item.flat === "101");
      if (!row) return route.fulfill({ status: 500 });
      const pendingPayment = row.pendingPayments.find(payment => payment.id === body.paymentId);
      if (!pendingPayment) return route.fulfill({ status: 409 });
      row.receivedDate = pendingPayment.receivedAt;
      row.paymentMode = pendingPayment.paymentMode;
      row.pendingPayments = [];
      row.paidToDatePaise = pendingPayment.amountPaise;
      row.receivedPaise = pendingPayment.amountPaise;
      row.outstandingPaise = "85000";
      row.status = "partial";
      row.verifiedPayments = [{
        id: pendingPayment.id,
        amountPaise: pendingPayment.amountPaise,
        receivedAt: pendingPayment.receivedAt,
        paymentMode: row.paymentMode,
        receiptNumber,
        createdBy: "admin-1",
        transactionReference: "test-reference",
        remarks: null,
      }];
      return route.fulfill({ json: { payment: { id: paymentId, status: "verified" } } });
    }
    return route.fulfill({ status: 400, json: { error: { code: "unsupported_action", message: "Unsupported action." } } });
  });

  await page.route("**/api/admin/maintenance/receipt**", route => route.fulfill({
    status: 200,
    body: "%PDF-1.4 fixture",
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${receiptNumber}.pdf"`,
    },
  }));

  return {
    months,
    rows,
    setApartmentName: (value: string) => { apartmentName = value; },
    setMonthlyRatePaise: (value: string) => { monthlyRatePaise = value; },
    getSubmittedReceivedTime: () => submittedReceivedTime,
    getSubmittedReceivedAt: () => submittedReceivedAt,
    getSubmittedReference: () => submittedReference,
    getSubmittedRemarks: () => submittedRemarks,
    getSubmittedProof: () => submittedProof,
    paymentId,
    receiptNumber,
  };
}

test("Admin login page returns to the public page at all viewport sizes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Admin Login" })).toBeVisible();
  await expect(page.getByText("Sign in to manage society operations")).toBeVisible();
  await expect(page.getByRole("list", { name: "Admin features" }).getByRole("listitem")).toHaveCount(4);
  await expect(page.getByLabel("Email address")).toBeVisible();
  const password = page.getByRole("textbox", { name: "Password" });
  await expect(password).toBeVisible();
  await expect(password).toHaveAttribute("type", "password");
  await expect(page.getByRole("checkbox", { name: "Remember me" })).toBeVisible();
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await expect(page.getByRole("status")).toContainText("Contact your apartment administrator to reset your password.");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(password).toHaveAttribute("type", "password");
  const publicPageLink = page.getByRole("link", { name: "Back to public page" });
  for (const viewport of [{ width: 1366, height: 768 }, { width: 980, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await expect(publicPageLink).toBeVisible();
    await expect(publicPageLink).toHaveAttribute("href", "/");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await publicPageLink.click();
  await expect(page).toHaveURL("/");
});

test("admin financial cards use selected months and calculate the available balance", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-15T12:00:00+05:30") });
  await page.setViewportSize({ width: 1366, height: 900 });
  await mockMaintenanceApi(page);
  await page.route("**/api/public/financial**", route => route.fulfill({
    json: {
      snapshot: {
        id: "statement-2026-12",
        billing_month: "2026-12-01",
        financial_year: "2026-27",
        statement_status: "finalized",
        opening_available_paise: "5000000",
        reserve_fund_paise: "0",
        maintenance_per_flat_paise: "200000",
        net_collectible_maintenance_paise: "4000000",
        maintenance_received_paise: "3600000",
        previous_dues_collected_paise: "0",
        advance_payments_paise: "0",
        other_income_paise: "500000",
        total_income_paise: "4100000",
        total_expenditure_paise: "2850000",
        monthly_surplus_paise: "1250000",
        closing_available_paise: "99999999",
        fully_paid_flats: 18,
        partially_paid_flats: 0,
        unpaid_flats: 2,
        collection_percentage_basis_points: 9000,
        expenditure_categories: {},
        published_at: "2026-12-15T12:00:00.000Z",
      },
      history: [],
    },
  }));
  await page.goto("/admin");
  const cards = page.locator("article[class*='summaryCard']");
  await expect(cards).toHaveCount(5);
  await expect(cards.nth(0)).toContainText("November 2026 Balance");
  await expect(cards.nth(0)).toContainText("₹50,000");
  await expect(cards.nth(1)).toContainText("December Maintenance Received");
  await expect(cards.nth(1)).toContainText("₹36,000");
  await expect(cards.nth(2)).toContainText("Other Income");
  await expect(cards.nth(2)).toContainText("₹5,000");
  await expect(cards.nth(3)).toContainText("December Expenses");
  await expect(cards.nth(3)).toContainText("₹28,500");
  await expect(cards.nth(4)).toContainText("Overall Available Balance");
  await expect(cards.nth(4)).toContainText("₹62,500");
  await expect(cards.nth(0)).toHaveClass(/summaryBalance/);
  await expect(cards.nth(1)).toHaveClass(/summaryMaintenance/);
  await expect(cards.nth(2)).toHaveClass(/summaryOtherIncome/);
  await expect(cards.nth(3)).toHaveClass(/summaryExpenses/);
  await expect(cards.nth(4)).toHaveClass(/summaryOverall/);

  const reportingMonth = page.getByLabel("Reporting month");
  const januaryRequest = page.waitForRequest("**/api/public/financial?month=01&year=2026");
  await reportingMonth.selectOption("1");
  await januaryRequest;
  await expect(cards.nth(0)).toContainText("December 2025 Balance");
  await expect(cards.nth(1)).toContainText("January Maintenance Received");
  await expect(cards.nth(3)).toContainText("January Expenses");
  await page.getByRole("button", { name: "Switch language" }).click();
  await expect(cards.nth(0)).toContainText("నిల్వ");
  await expect(cards.nth(1)).toContainText("అందిన నిర్వహణ రుసుము");
  await expect(cards.nth(2)).toContainText("ఇతర ఆదాయం");
  await expect(cards.nth(3)).toContainText("ఖర్చులు");
  await expect(cards.nth(4)).toContainText("మొత్తం అందుబాటు నిల్వ");
});

test("Admin dashboard requires sign-in when the session is missing", async ({ page }) => {
  await page.route("**/api/admin/maintenance**", route => route.fulfill({
    status: 401,
    json: { error: { code: "sign_in_required", message: "Sign in with an authorized apartment account." } },
  }));
  const maintenanceResponse = page.waitForResponse(response =>
    response.url().includes("/api/admin/maintenance") && response.request().method() === "GET",
  );
  await page.goto("/admin");
  await maintenanceResponse;
  await expect(page.getByRole("heading", { name: "Admin Login" })).toBeVisible();
  await expect(page.getByLabel("Email address")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Password" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign In" })).toBeEnabled();
  await expect(page.getByRole("button", { name: /Flat 501:/ })).toHaveCount(0);
});

test("admin preview uses approved-only empty states and navigates to modules", async ({ page }) => {
  await page.route("**/api/public/financial**", route => route.fulfill({
    json: { snapshot: null, history: [], availablePeriods: [] },
  }));
  await page.route("**/api/admin/maintenance**", route => route.fulfill({
    status: 503,
    json: { error: { code: "maintenance_unavailable", message: "Maintenance records are unavailable." } },
  }));
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "MY ABODE THE SIRIUS" })).toBeVisible();
  const reportingMonth = page.getByLabel("Reporting month");
  const reportingYear = page.getByLabel("Reporting year");
  await expect(reportingMonth.locator("option")).toHaveCount(12);
  await expect(reportingYear.locator("option").first()).toHaveAttribute("value", "2023");
  await expect(reportingYear.locator("option").last()).toHaveAttribute("value", String(new Date().getFullYear()));
  await reportingYear.selectOption("2023");
  await reportingMonth.selectOption("2");
  await expect(reportingMonth).toHaveValue("2");
  await expect(page.getByLabel("Reporting period")).toHaveCount(0);

  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  await expect(page.getByRole("heading", { name: /^Expenses & Bills/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Add New Expense (with Bill)" })).toBeVisible();
  await expect(page.getByLabel("Tanker supplier")).toBeVisible();
  await page.getByLabel("Expense category").selectOption("Staff Salary");
  await expect(page.getByLabel("Salary month")).toBeVisible();
  await expect(page.getByLabel("Tanker supplier")).toHaveCount(0);

  await page.getByRole("button", { name: "Reports", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Reports View monthly accounts and download reports" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "Maintenance records are unavailable." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Download Excel", exact: true })).toBeEnabled();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Excel from spreadsheet icon" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/_TEMPLATE\.xlsx$/);
  const filePath = await download.path();
  expect(filePath).not.toBeNull();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath!);
  const accounts = workbook.getWorksheet("Monthly Accounts");
  expect(accounts?.getCell(3, 1).value).toBe(
    "20 Flats | 5 Floors | 4 Flats per Floor · BLANK TEMPLATE · NO RECORDS LOADED",
  );
  expect(accounts?.getRow(7).getCell(2).value).toBe("501");
  expect(accounts?.getRow(7).getCell(3).value).toBe("");
  expect(accounts?.getRow(7).getCell(5).value).toBe("");
  expect(accounts?.getRow(7).getCell(6).value).toBe("No Record");
  expect(accounts?.getRow(26).getCell(2).value).toBe("104");
  await expect(page.getByRole("status").filter({ hasText: "not evidence that no payments exist" })).toBeVisible();
});

test("Reports exports a 20-flat blank template when no monthly rows exist", async ({ page }) => {
  await page.route("**/api/public/financial**", route => route.fulfill({
    json: { snapshot: null, history: [], availablePeriods: [] },
  }));
  await page.route("**/api/admin/maintenance**", route => route.fulfill({
    json: { month: "2026-12", apartmentName: "MY ABODE THE SIRIUS", userId: "admin-1", flats: [] },
  }));
  await page.goto("/admin");
  await page.getByRole("button", { name: "Reports", exact: true }).click();
  await expect(page.getByRole("button", { name: "Download Excel", exact: true })).toBeEnabled();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Excel", exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/_TEMPLATE\.xlsx$/);
  const filePath = await download.path();
  expect(filePath).not.toBeNull();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath!);
  const accounts = workbook.getWorksheet("Monthly Accounts");
  expect(accounts?.getRow(6).getCell(2).value).toBe("Flat No.");
  expect(accounts?.getRow(7).getCell(2).value).toBe("501");
  expect(accounts?.getRow(26).getCell(2).value).toBe("104");
});

test("admin workspace keeps mobile navigation and flat cards usable", async ({ page }) => {
  await mockMaintenanceApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin");
  await expect(page.getByRole("navigation", { name: "Mobile admin navigation" })).toBeVisible();
  await page.getByRole("navigation", { name: "Mobile admin navigation" }).getByRole("button", { name: "Payments" }).click();
  await page.getByRole("button", { name: /Flat 101: Unpaid/ }).click();
  await expect(page.getByRole("dialog").getByLabel("Resident Name")).toHaveValue("Fixture Resident");
  await expect(page.getByRole("dialog").getByLabel("Amount", { exact: true })).toHaveValue("₹2,000");
  await expect(page.getByRole("dialog").getByRole("button", { name: "Save Payment" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("admin dashboard and expense form fit an intermediate tablet viewport", async ({ page }) => {
  await page.setViewportSize({ width: 980, height: 900 });
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "MY ABODE THE SIRIUS" })).toBeVisible();
  const firstMetric = await page.locator("section[aria-label='Financial summary'] article").first().boundingBox();
  expect(firstMetric).not.toBeNull();
  for (const card of await page.locator("section[aria-label='Financial summary'] article").all()) {
    expect((await card.boundingBox())?.y).toBe(firstMetric?.y);
  }
  const floorPanel = await page.getByRole("heading", { name: /Flat-wise Maintenance Status/ }).locator("xpath=ancestor::section[1]").boundingBox();
  const summaryPanel = await page.getByRole("heading", { name: "Monthly Financial Summary" }).locator("xpath=ancestor::section[1]").boundingBox();
  expect(floorPanel).not.toBeNull();
  expect(summaryPanel).not.toBeNull();
  expect(summaryPanel?.y).toBe(floorPanel?.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Add New Expense (with Bill)" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("admin workspace switches to Telugu", async ({ page }) => {
  await mockMaintenanceApi(page);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Switch language" }).click();
  await expect(page.getByRole("heading", { name: "డాష్‌బోర్డ్ – నెలవారీ ఖాతాలు" })).toBeVisible();
  await expect(page.getByText("నమూనా గణాంకాలు · డిజైన్ ప్రివ్యూ")).toHaveCount(0);
  await page.getByRole("button", { name: "నిర్వహణ", exact: true }).last().click();
  await expect(page.getByRole("heading", { name: "నెలవారీ నిర్వహణ రుసుము రిజిస్టర్" })).toBeVisible();
  await expect(page.getByRole("button", { name: "చెల్లింపును నమోదు చేయండి" })).toBeVisible();
});

test("admin sidebar matches the six primary reference sections", async ({ page }) => {
  await page.goto("/admin");
  const brandName = page.locator('a[aria-label="My Abode The Sirius home"] > span:last-child');
  await expect(brandName.locator("b")).toBeVisible();
  await expect(brandName.locator("small")).toBeVisible();
  expect(await brandName.evaluate(element => {
    const firstLineTop = element.querySelector("b")?.getBoundingClientRect().top;
    const secondLineTop = element.querySelector("small")?.getBoundingClientRect().top;
    return firstLineTop !== undefined && secondLineTop !== undefined && Math.abs(firstLineTop - secondLineTop) < 1;
  })).toBe(true);
  const sections = [
    "Dashboard",
    "Maintenance",
    "Expenses",
    "Water Tankers",
    "Reports",
    "Settings",
  ];
  for (const section of sections) {
    await expect(page.getByRole("button", { name: section, exact: true }).first()).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Dashboard", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: "More modules", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "AMC / Services", exact: true })).toHaveCount(0);
});

test("Settings explains a missing migration and can retry loading", async ({ page }) => {
  await mockMaintenanceApi(page);
  let settingsLoads = 0;
  await page.route("**/api/admin/settings/backups", route => route.fulfill({
    json: { walgEnabled: false, pitrEnabled: false, latestBackup: null },
  }));
  await page.route("**/api/admin/settings", async route => {
    settingsLoads += 1;
    await route.fulfill({
      status: 503,
      json: {
        error: {
          code: "settings_migration_missing",
          message: "Apply supabase/migrations/20261208140000_persistent_apartment_settings.sql to this Supabase project, then retry.",
        },
      },
    });
  });
  await page.goto("/admin");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const alert = page.getByRole("region", { name: "Settings" }).getByRole("alert");
  await expect(alert).toContainText("20261208140000_persistent_apartment_settings.sql");
  await expect(alert).toContainText("Displayed values are reference defaults and have not been saved.");
  await expect(page.getByLabel("Monthly Maintenance Amount (₹) *")).toHaveValue("");
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => settingsLoads).toBe(2);
});

test("saved maintenance rate syncs to both pages and payment saves mark the amount received", async ({ page }) => {
  const maintenanceApi = await mockMaintenanceApi(page);
  let apartmentName = "MY ABODE THE SIRIUS";
  let monthlyRatePaise = "200000";
  const settings = () => ({
    name: apartmentName,
    location: "Bandlaguda Jagir, Hyderabad",
    monthlyRatePaise,
    effectiveFrom: "2026-12",
    autoCreateMonthlyBills: true,
    financialYearStart: "2026-04-01",
    notificationPreferences: {
      maintenanceDue: true,
      expenseApproval: true,
      amcRenewal: true,
      monthlyAccount: true,
      generalNotices: true,
    },
    whatsappRemindersEnabled: false,
    whatsappReminderDays: 3,
    whatsappIncludePendingFlats: true,
    approvalWorkflowEnabled: true,
  });
  let holdNextSettingsRead = false;
  let notifyHeldSettingsReadStarted: (() => void) | undefined;
  let releaseHeldSettingsRead: (() => void) | undefined;
  await page.route("**/api/admin/settings/backups", route => route.fulfill({
    json: { walgEnabled: true, pitrEnabled: false, latestBackup: null },
  }));
  await page.route("**/api/admin/settings", async route => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as { name?: string; monthlyRatePaise?: string };
      if (body.name) {
        apartmentName = body.name;
        maintenanceApi.setApartmentName(apartmentName);
      }
      if (body.monthlyRatePaise) {
        monthlyRatePaise = body.monthlyRatePaise;
        maintenanceApi.setMonthlyRatePaise(monthlyRatePaise);
      }
      return route.fulfill({ json: { saved: true } });
    }
    if (holdNextSettingsRead) {
      holdNextSettingsRead = false;
      const staleResponse = {
        settings: settings(),
        users: [{ id: "admin-1", email: "admin@example.com", role: "super_admin", active: true }],
        userDirectoryMessage: null,
        currentUserId: "admin-1",
        currentUserRole: "super_admin",
      };
      notifyHeldSettingsReadStarted?.();
      await new Promise<void>(resolve => { releaseHeldSettingsRead = resolve; });
      return route.fulfill({ json: staleResponse });
    }
    return route.fulfill({
      json: {
        settings: settings(),
        users: [{ id: "admin-1", email: "admin@example.com", role: "super_admin", active: true }],
        userDirectoryMessage: null,
        currentUserId: "admin-1",
        currentUserRole: "super_admin",
      },
    });
  });

  await page.goto("/admin");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("Apartment Name *").fill("Sirius Residency");
  await page.getByLabel("Monthly Maintenance Amount (₹) *").fill("4000");
  await page.getByRole("button", { name: "Save All Changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved to the shared apartment database." })).toBeVisible();

  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sirius Residency" })).toBeVisible();
  await expect(page.getByText("₹4,000.00", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Flat 503:/ }).click();
  let dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Sirius Residency");
  await expect(dialog.getByLabel("Amount", { exact: true })).toHaveValue("₹4,000");
  await expect(dialog.getByLabel("Payment amount (₹)")).toHaveValue("");
  await expect(dialog.getByLabel("Payment status")).toHaveCount(0);
  await expect(dialog.getByRole("radio", { name: "UPI / Bank Transfer" })).toBeChecked();
  await expect(dialog.getByRole("radio", { name: "Cash" })).toBeVisible();
  await expect(dialog.getByLabel("Payment proof (optional)")).toBeVisible();
  await expect(dialog.getByLabel("Payment Date")).toHaveValue("");
  await expect(dialog.getByRole("button", { name: "Save Payment" })).toBeDisabled();
  await expect(dialog.getByText("Payment history")).toHaveCount(0);
  await dialog.getByLabel("Payment amount (₹)").fill("2000");
  await expect(dialog.getByRole("button", { name: "Save Payment" })).toBeDisabled();
  await dialog.getByLabel("Payment Date").fill("2026-12-10");
  await expect(dialog.getByRole("button", { name: "Save Payment" })).toBeEnabled();
  await dialog.getByLabel("Transaction / Reference No. (optional)").fill("Ref-123");
  await dialog.getByLabel("Remarks (optional)").fill("Collected in person");
  await dialog.getByLabel("Payment proof (optional)").setInputFiles({
    name: "payment-proof.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("receipt"),
  });
  await dialog.getByRole("button", { name: "Save Payment" }).click();
  expect(maintenanceApi.getSubmittedReference()).toBe("Ref-123");
  expect(maintenanceApi.getSubmittedRemarks()).toBe("Collected in person");
  expect(maintenanceApi.getSubmittedProof()).toBe(true);
  await expect(dialog.getByLabel("Payment Date")).toHaveValue("");
  await expect(dialog.getByLabel("Transaction / Reference No. (optional)")).toHaveValue("");
  await expect(dialog.getByLabel("Remarks (optional)")).toHaveValue("");
  await expect(dialog.getByRole("status").filter({ hasText: "Payment saved and verified" })).toBeVisible();
  await expect(dialog.getByText("Payment history")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "Maintenance", exact: true }).last().click();
  const maintenanceRows = page.getByRole("table").getByRole("row");
  await expect(maintenanceRows).toHaveCount(21);
  for (let index = 1; index < 21; index += 1) {
    await expect(maintenanceRows.nth(index).locator("td").nth(2)).toHaveText("₹4,000");
  }
  const flat102Row = page.getByRole("row").filter({ hasText: /^102/ });
  await expect(flat102Row.locator("td").nth(2)).toHaveText("₹4,000");
  const flat503Row = page.getByRole("row").filter({ hasText: /^503/ });
  await expect(flat503Row.locator("td").nth(2)).toHaveText("₹4,000");
  await page.getByRole("button", { name: /Flat 102:/ }).click();
  dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Amount", { exact: true })).toHaveValue("₹4,000");
  await expect(dialog.getByLabel("Payment amount (₹)")).toHaveValue("");
  await expect(dialog.getByRole("button", { name: "Save Payment" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: /Flat 502:/ }).click();
  dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Payment amount (₹)")).toHaveValue("");
  await expect(dialog.getByRole("button", { name: "Save Payment" })).toBeDisabled();
  await dialog.getByLabel("Payment amount (₹)").fill("1200");
  await expect(dialog.getByRole("button", { name: "Save Payment" })).toBeDisabled();
  await dialog.getByLabel("Payment Date").fill("2026-12-10");
  await expect(dialog.getByRole("button", { name: "Save Payment" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Save Payment" }).click();
  await expect(dialog.getByRole("status").filter({ hasText: "Payment saved and verified" })).toBeVisible();

  await dialog.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByLabel("Monthly Maintenance Amount (₹) *")).toHaveValue("4000.00");

  monthlyRatePaise = "450000";
  maintenanceApi.setMonthlyRatePaise(monthlyRatePaise);
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.getByLabel("Monthly Maintenance Amount (₹) *")).toHaveValue("4500.00");
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await expect(page.getByText("₹4,500.00", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Flats & Maintenance" }).click();
  await expect(page.getByLabel("Monthly Maintenance Amount (₹) *")).toHaveValue("4500.00");
  holdNextSettingsRead = true;
  const heldReadStarted = new Promise<void>(resolve => { notifyHeldSettingsReadStarted = resolve; });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await heldReadStarted;
  await page.getByLabel("Monthly Maintenance Amount (₹) *").fill("5000");
  await page.getByRole("button", { name: "Save Changes", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved to the shared apartment database." })).toBeVisible();
  releaseHeldSettingsRead?.();
  await expect(page.getByLabel("Monthly Maintenance Amount (₹) *")).toHaveValue("5000.00");
});

test("expense entry persists private attachments and supports draft and review submission", async ({ page }) => {
  const submissions: string[] = [];
  await page.route("**/api/admin/expenses", async route => {
    if (route.request().method() === "GET") {
      await route.fulfill({ status: 200, json: { expenses: [] } });
      return;
    }
    submissions.push(route.request().postDataBuffer()?.toString("utf8") ?? "");
    await route.fulfill({ status: 201, json: { expenseId: `expense-${submissions.length}` } });
  });
  await mockMaintenanceApi(page);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Add New Expense (with Bill)" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Expense Details" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Vendor / Payment Details" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Category-Specific Details" })).toBeVisible();
  await expect(page.getByLabel("Tanker supplier")).toBeVisible();
  await page.getByLabel("Expense date").fill("2026-12-10");
  await page.getByLabel("Expense amount (₹)").fill("9000");
  await page.getByLabel("Number of tankers").fill("2");
  await expect(page.getByLabel("Rate per tanker (₹)")).toHaveValue("₹4,500");
  await page.getByLabel("Tanker supplier").fill("Test Water Supplier");
  await page.getByLabel("Quantity (litres)").fill("10000");
  await page.getByLabel("Expense description").fill("Monthly water delivery");
  await page.getByLabel("Upload Bill / Invoice").setInputFiles({
    name: "water-bill.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 test bill"),
  });
  await page.getByLabel("Request public visibility after approval").check();
  await page.getByRole("button", { name: "Save as Draft" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Expense draft saved." })).toBeVisible();
  expect(submissions).toHaveLength(1);
  expect(submissions[0]).toContain("Test Water Supplier");
  expect(submissions[0]).toContain("approvalStatus");
  await page.getByLabel("Expense date").fill("2026-12-10");
  await page.getByLabel("Expense amount (₹)").fill("9000");
  await page.getByLabel("Tanker supplier").fill("Test Water Supplier");
  await page.getByLabel("Quantity (litres)").fill("10000");
  await page.getByLabel("Expense description").fill("Monthly water delivery");
  await page.getByLabel("Upload Bill / Invoice").setInputFiles({
    name: "water-bill.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 test bill"),
  });
  await page.getByRole("button", { name: "Submit for Approval" }).click();
  await expect(page.getByRole("status").filter({ hasText: "submitted for committee review" })).toBeVisible();
  expect(submissions).toHaveLength(2);
  await page.getByLabel("Expense category").selectOption("Staff Salary");
  await expect(page.getByLabel("Tanker supplier")).toHaveCount(0);
  await expect(page.getByLabel("Salary month")).toBeVisible();
});

test("saved draft expenses show a delete icon and refresh after deletion", async ({ page }) => {
  let deleted = false;
  await page.route("**/api/admin/expenses", async route => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        status: 200,
        json: {
          expenses: deleted ? [] : [{
            id: "c2d81770-40f3-4f2e-b3df-c2ed474fc292",
            category: "repairs",
            expenseDate: "2026-12-10",
            amountPaise: "12345",
            description: "Repair entry",
            billAvailable: false,
            billNumber: null,
            approvalStatus: "draft",
            canDelete: true,
          }],
        },
      });
      return;
    }
    if (route.request().method() === "DELETE") {
      deleted = true;
      await route.fulfill({ status: 200, json: { deleted: true } });
      return;
    }
    await route.fulfill({ status: 201, json: { expenseId: "new-expense" } });
  });

  await mockMaintenanceApi(page);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  const deleteButton = page.getByRole("button", { name: "Delete expense Repairs" });
  await expect(deleteButton).toBeVisible();
  await deleteButton.click();
  const confirmation = page.getByRole("alertdialog", { name: "Delete expense?" });
  await confirmation.getByRole("button", { name: "Delete expense" }).click();
  await expect(page.getByText("No expense records have been saved.")).toBeVisible();
});

test("expense save errors prompt for admin sign-in instead of silently doing nothing", async ({ page }) => {
  await page.route("**/api/admin/expenses", route => route.fulfill({
    status: 401,
    json: { error: { code: "sign_in_required", message: "Sign in with an authorized apartment account to save expenses." } },
  }));
  await mockMaintenanceApi(page);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  await page.getByLabel("Expense amount (₹)").fill("9000");
  await page.getByLabel("Tanker supplier").fill("Test Water Supplier");
  await page.getByLabel("Quantity (litres)").fill("10000");
  await page.getByLabel("Expense description").fill("Monthly water delivery");
  await page.getByLabel("Upload Bill / Invoice").setInputFiles({
    name: "water-bill.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 test bill"),
  });
  await page.getByRole("button", { name: "Submit for Approval" }).click();
  await expect(page.getByRole("heading", { name: "Admin sign in required" })).toBeVisible();
  await expect(page.getByLabel("Email address")).toBeVisible();
  await expect(page.getByLabel("Expense amount (₹)")).toHaveValue("9000");
});

test("maintenance register shows all flats and queries the selected month", async ({ page }) => {
  const api = await mockMaintenanceApi(page);
  await page.goto("/admin");
  await expect(page.getByRole("button", { name: /Flat 501: Fully paid/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Flat 502: Partial/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Flat 503: Unpaid/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Flat 504: No billing data/ })).toBeVisible();
  await page.getByRole("button", { name: "Maintenance", exact: true }).last().click();
  await expect(page.getByRole("heading", { name: "Monthly Maintenance Register" })).toBeVisible();
  await expect(page.getByLabel("Month", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Year", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Maintenance financial summary").locator("article")).toHaveCount(3);
  await expect(page.getByRole("table").getByRole("row")).toHaveCount(21);
  for (const flat of flatNumbers) {
    await expect(page.getByRole("button", { name: new RegExp(`Flat ${flat}:`) })).toBeVisible();
  }
  await expect(page.getByRole("row").filter({ hasText: "501" }).locator("td").nth(1)).toHaveText("—");
  await expect(page.getByRole("row").filter({ hasText: "501" }).locator("td").nth(4)).toHaveText("10/12/2026");
  await expect(page.getByRole("row").filter({ hasText: "501" }).locator("td").nth(5)).toHaveText("10:30");
  await expect(page.getByRole("row").filter({ hasText: "501" }).locator("td").nth(6)).toHaveText("UPI");
  await expect(page.getByRole("button", { name: /Flat 501: Paid/ }).locator("svg")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Flat 502: Partial/ }).locator("svg")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Flat 503: Unpaid/ }).locator("svg")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Flat 504: Not billed/ }).locator("svg")).toHaveCount(1);
  await page.getByRole("button", { name: /Flat 401: Not billed/ }).click();
  await expect(page.getByRole("dialog").getByLabel("Payment amount (₹)")).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Save Payment" })).toBeDisabled();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await page.getByLabel("Month", { exact: true }).selectOption("11");
  await page.getByLabel("Year", { exact: true }).selectOption("2025");
  await expect.poll(() => api.months[api.months.length - 1]).toBe("2025-11");
});

test("maintenance delete actions cover pending payments and unpaid bills across flats", async ({ page }) => {
  const api = await mockMaintenanceApi(page);
  const flat101 = api.rows.find(row => row.flat === "101");
  if (!flat101) throw new Error("Maintenance fixture flat 101 was not created.");
  flat101.pendingPayments = [{
    id: "20000000-0000-4000-8000-000000000101",
    amountPaise: "25000",
    receivedAt: "2026-12-10T05:00:00.000Z",
    paymentMode: "upi",
    receiptNumber: "SIR-202612-DELETE",
    createdBy: "admin-2",
    transactionReference: null,
    remarks: null,
  }];
  page.on("dialog", dialog => void dialog.accept());
  await page.goto("/admin");
  await page.getByRole("button", { name: "Maintenance", exact: true }).last().click();

  await page.getByRole("button", { name: /Review Pending Payments/ }).click();
  const paymentDialog = page.getByRole("dialog");
  await expect(paymentDialog.getByRole("button", { name: "Delete pending payment" })).toBeVisible();
  await paymentDialog.getByRole("button", { name: "Delete pending payment" }).click();
  await expect(paymentDialog.getByText("No payments recorded for this month.")).toBeVisible();
  await paymentDialog.getByRole("button", { name: "Close" }).click();

  const unpaidBillDelete = page.getByRole("button", { name: "Delete unpaid bill for flat 503" });
  await expect(unpaidBillDelete).toBeVisible();
  await unpaidBillDelete.click();
  await expect(page.getByRole("button", { name: /Flat 503: Not billed/ })).toBeVisible();

  await page.getByRole("button", { name: /Clear unverified payments and unpaid bills/ }).click();
  const cleanupDialog = page.getByRole("alertdialog", { name: "Clear unverified maintenance data?" });
  await cleanupDialog.getByLabel("Type CLEAR UNVERIFIED MAINTENANCE to confirm.").fill("CLEAR UNVERIFIED MAINTENANCE");
  await cleanupDialog.getByRole("button", { name: "Clear records" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Cleanup complete" })).toContainText("Automatic billing was paused");
  await expect(page.getByRole("button", { name: /Flat 101: Not billed/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Flat 503: Not billed/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Flat 501: Paid/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Flat 502: Partial/ })).toBeVisible();
});

test("maintenance setup saves only the resident name and uses the shared amount", async ({ page }) => {
  await mockMaintenanceApi(page);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Maintenance", exact: true }).last().click();
  await page.getByRole("button", { name: /Flat 401: Not billed/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Payment amount (₹)")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Save Payment" })).toBeDisabled();
  await dialog.getByLabel("Resident Name").fill("New Resident");
  await expect(dialog.getByLabel("Amount", { exact: true })).toHaveValue("₹2,000");
  await dialog.getByRole("button", { name: "Save Name", exact: true }).click();
  await expect(dialog.getByRole("status").filter({ hasText: "Resident name saved" })).toBeVisible();
  await expect(dialog.getByLabel("Payment amount (₹)")).toBeVisible();
});

test("flat popup saves a resident name without changing the shared rate or issued bill", async ({ page }) => {
  const api = await mockMaintenanceApi(page);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Maintenance", exact: true }).last().click();
  await page.getByRole("button", { name: /Flat 101: Unpaid/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Resident Name")).toHaveValue("Fixture Resident");
  await expect(dialog.getByLabel("Amount", { exact: true })).toHaveValue("₹2,000");
  await dialog.getByLabel("Resident Name").fill("Updated Resident");
  await dialog.getByRole("button", { name: "Save Name", exact: true }).click();
  await expect(dialog.getByRole("status").filter({ hasText: "Resident name saved" })).toBeVisible();
  await expect(dialog.getByLabel("Resident Name")).toHaveValue("Updated Resident");
  await expect(dialog.getByLabel("Amount", { exact: true })).toHaveValue("₹2,000");
  await expect(page.getByRole("row").filter({ hasText: "101" }).locator("td").nth(1)).toHaveText("Updated Resident");
  await expect(page.getByRole("row").filter({ hasText: "101" }).locator("td").nth(2)).toHaveText("₹2,000");
  await dialog.getByRole("button", { name: "Close" }).click();
  await page.getByLabel("Month", { exact: true }).selectOption("11");
  await page.getByLabel("Year", { exact: true }).selectOption("2025");
  await expect.poll(() => api.months[api.months.length - 1]).toBe("2025-11");
  await page.getByRole("button", { name: /Flat 101: Unpaid/ }).click();
  await expect(page.getByRole("dialog").getByLabel("Resident Name")).toHaveValue("Updated Resident");
});

test("one admin records maintenance payments and they are credited immediately", async ({ page }) => {
  const api = await mockMaintenanceApi(page);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Maintenance", exact: true }).last().click();
  await page.getByRole("button", { name: /Flat 101: Unpaid/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Resident Name")).toHaveValue("Fixture Resident");
  await expect(dialog.getByLabel("Amount", { exact: true })).toHaveValue("₹2,000");
  await expect(dialog.getByText("Pending Amount")).toBeVisible();
  await expect(dialog.getByLabel("Payment status")).toHaveCount(0);
  await expect(dialog.getByLabel("Transaction / Reference No. (optional)")).toHaveValue("");
  await expect(dialog.getByLabel("Remarks (optional)")).toHaveValue("");
  await expect(dialog.getByLabel("Payment Date")).toHaveValue("");
  await expect(dialog.getByLabel("Payment amount (₹)")).toHaveValue("");
  await expect(dialog.getByRole("button", { name: "Save Payment" })).toBeDisabled();
  await page.getByLabel("Payment amount (₹)").fill("1200");
  await page.getByLabel("Payment Date").fill("2026-12-12");
  await expect(dialog.locator('[class*="maintenanceMetricReceived"] strong')).toHaveText("₹1,200");
  await expect(dialog.locator('[class*="maintenanceMetricPending"] strong')).toHaveText("₹850");
  await expect(dialog.getByRole("button", { name: "Save Payment" })).toBeEnabled();
  await expect(page.getByLabel("Payment time")).toHaveCount(0);
  await expect(dialog.getByText("Payment history")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save Payment" }).click();
  expect(api.getSubmittedReceivedTime()).toMatch(/^\d{2}:\d{2}$/);
  expect(api.getSubmittedReceivedAt()).toMatch(/^2026-12-1[12]T\d{2}:\d{2}:00\.000Z$/);
  await expect(dialog.getByRole("status").filter({ hasText: "Payment saved and verified" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: /^101/ }).getByRole("img", { name: "Received" })).toBeVisible();
  await expect(dialog.getByText("Payment history")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).click();
  const paymentRow = page.getByRole("row").filter({ hasText: "101" });
  await expect(paymentRow.locator("td").nth(3)).toHaveText("₹1,200");
  await expect(paymentRow.locator("td").nth(4)).toHaveText("12/12/2026");
  await expect(paymentRow.locator("td").nth(5)).toHaveText(/^\d{2}:\d{2}$/);
  await expect(paymentRow.locator("td").nth(6)).toHaveText("UPI / Bank Transfer");
  await expect(paymentRow.getByRole("img", { name: "Received" })).toBeVisible();
  await expect(page.getByText("Partial (2)", { exact: true })).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Receipts" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe(`${api.receiptNumber}.pdf`);
});

test("one admin can verify a legacy pending maintenance payment", async ({ page }) => {
  const api = await mockMaintenanceApi(page);
  const flat101 = api.rows.find(row => row.flat === "101");
  if (!flat101) throw new Error("Maintenance fixture flat 101 was not created.");
  flat101.pendingPayments = [{
    id: api.paymentId,
    amountPaise: "120000",
    receivedAt: "2026-12-12T05:00:00.000Z",
    paymentMode: "upi",
    receiptNumber: api.receiptNumber,
    createdBy: "admin-1",
    transactionReference: "test-reference",
    remarks: null,
  }];
  await page.goto("/admin");
  await page.getByRole("button", { name: "Maintenance", exact: true }).last().click();
  await page.getByRole("button", { name: /Review Pending Payments/ }).click();
  const dialog = page.getByRole("dialog");
  const verifyButton = dialog.getByRole("button", { name: "Verify payment" });
  await expect(verifyButton).toBeEnabled();
  await verifyButton.click();
  await expect(dialog.getByRole("table").getByRole("row").nth(1)).toContainText("Received");
  await expect(page.getByRole("row").filter({ hasText: /^101/ }).getByRole("img", { name: "Received" })).toBeVisible();
});

test("maintenance register defaults to this month and bill generation does not duplicate bills", async ({ page }) => {
  await mockMaintenanceApi(page);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Maintenance", exact: true }).last().click();
  const currentPeriod = await page.evaluate(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });
  const [currentYear, currentMonth] = currentPeriod.split("-");
  await expect(page.getByLabel("Year", { exact: true })).toHaveValue(currentYear);
  await expect(page.getByLabel("Month", { exact: true })).toHaveValue(String(Number(currentMonth)));
  await expect(page.getByRole("status").filter({ hasText: "Monthly bills generated: 1." })).toBeVisible();
  await page.getByRole("button", { name: "Generate Monthly Bills" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Monthly bills generated: 0." })).toBeVisible();
  await page.getByRole("button", { name: "Generate Monthly Bills" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Monthly bills generated: 0." })).toBeVisible();
  await expect(page.getByRole("button", { name: /Flat 102: Unpaid/ })).toBeVisible();
});

test("Reports centralizes Excel downloads and exports the authorized maintenance period", async ({ page }) => {
  const api = await mockMaintenanceApi(page);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Reports", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Reports & Excel Downloads" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Download Monthly Accounts" })).toBeVisible();
  await expect(page.getByLabel("Month")).toBeVisible();
  await expect(page.getByLabel("Year")).toBeVisible();
  await expect(page.getByRole("button", { name: "Download Excel", exact: true })).toBeEnabled();
  const spreadsheetIcon = page.getByRole("button", { name: "Download Excel from spreadsheet icon" });
  await expect(spreadsheetIcon).toHaveCSS("color", "rgb(22, 129, 61)");
  await expect(page.getByRole("button", { name: "Expenses & Bills Not connected" })).toBeDisabled();
  await page.getByLabel("Month").selectOption("11");
  await page.getByLabel("Year").selectOption("2026");
  await expect.poll(() => api.months[api.months.length - 1]).toBe("2026-11");
  const downloadPromise = page.waitForEvent("download");
  await spreadsheetIcon.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("MY_ABODE_Accounts_November_2026.xlsx");
  const filePath = await download.path();
  expect(filePath).not.toBeNull();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath!);
  expect(workbook.worksheets.map(sheet => sheet.name)).toEqual(["Monthly Accounts", "Water Tanker Details"]);
  const accountsSheet = workbook.getWorksheet("Monthly Accounts");
  const tankerSheet = workbook.getWorksheet("Water Tanker Details");
  expect([1, 2, 3, 4, 5, 6].map(column => accountsSheet?.getRow(6).getCell(column).value)).toEqual([
    "S.No.",
    "Flat No.",
    "Resident Name",
    "Received Date",
    "Amount (₹)",
    "Payment Status",
  ]);
  expect(accountsSheet?.getRow(7).getCell(2).value).toBe("501");
  expect([1, 2, 3, 4, 5].map(column => tankerSheet?.getRow(5).getCell(column).value)).toEqual([
    "S.No.",
    "Date",
    "Time",
    "Litres (L)",
    "Amount (₹)",
  ]);
});

test("saved maintenance payment markers match between Dashboard and Maintenance for all 20 flats", async ({ page }) => {
  await mockMaintenanceApi(page);
  await page.goto("/admin");
  const dashboardTiles = page.locator('[class*="flatCard"]');
  await expect(dashboardTiles).toHaveCount(20);
  const dashboardStatuses = await dashboardTiles.evaluateAll(tiles =>
    tiles.map(tile => (tile as HTMLButtonElement).getAttribute("aria-label") ?? ""),
  );
  expect(dashboardStatuses.some(status => status.includes("Paid"))).toBe(true);
  expect(dashboardStatuses.some(status => status.includes("Partial"))).toBe(true);
  expect(dashboardStatuses.some(status => status.includes("Unpaid"))).toBe(true);
  expect(dashboardStatuses.some(status => status.includes("Not billed"))).toBe(true);

  await page.getByRole("button", { name: "Maintenance", exact: true }).last().click();
  const maintenanceTiles = page.locator('button[class*="maintenanceFlat"]');
  await expect(maintenanceTiles).toHaveCount(20);
  const maintenanceStatuses = await maintenanceTiles.evaluateAll(tiles =>
    tiles.map(tile => (tile as HTMLButtonElement).getAttribute("aria-label") ?? ""),
  );
  const normalize = (statuses: string[]) => statuses.map(status =>
    status.replace("Fully paid", "Paid").replace("Partially paid", "Partial")
      .replace("No billing data", "Not billed"),
  );
  expect(normalize(maintenanceStatuses)).toEqual(normalize(dashboardStatuses));
});

test("dashboard and reports do not expose randomized preview records", async ({ page }) => {
  await page.route("**/api/public/financial**", route => route.fulfill({
    json: { snapshot: null, history: [], availablePeriods: [] },
  }));
  await mockMaintenanceApi(page);
  await page.goto("/admin");
  await expect(page.getByRole("button", { name: "Random preview", exact: true })).toHaveCount(0);
  await expect(page.getByText("Randomized demo data", { exact: false })).toHaveCount(0);
  await page.getByRole("button", { name: "Reports", exact: true }).click();
  await expect(page.getByRole("button", { name: "Download Excel", exact: true })).toBeEnabled();
  await expect(page.getByText("Randomized maintenance demo + workbook layout preview")).toHaveCount(0);
  await expect(page.getByText("RANDOMIZED DEMO DATA")).toHaveCount(0);
});

test("notification and profile controls open actionable menus", async ({ page }) => {
  const rows = createMaintenanceRows();
  const flat = rows.find(row => row.flat === "101");
  if (!flat) throw new Error("Maintenance fixture flat 101 was not created.");
  flat.pendingPayments = [{
    id: "pending-payment-1",
    amountPaise: "100000",
    receivedAt: "2026-12-10T05:00:00.000Z",
    paymentMode: "upi",
    receiptNumber: "SIR-202612-PENDING",
    createdBy: "admin-2",
    transactionReference: "test-reference",
    remarks: null,
  }];
  await page.route("**/api/admin/maintenance**", async route => {
    const month = new URL(route.request().url()).searchParams.get("month") ?? "2026-12";
    rows.forEach(row => { row.billingMonth = month; });
    await route.fulfill({
      json: { month, apartmentName: "MY ABODE THE SIRIUS", userId: "admin-1", monthlyMaintenancePaise: "200000", flats: rows },
    });
  });
  await page.goto("/admin");
  await page.getByRole("button", { name: "Notifications" }).click();
  const notificationDialog = page.getByRole("dialog", { name: "Notifications" });
  await expect(notificationDialog).toContainText("Flat 101");
  await expect(notificationDialog).toContainText("₹1,000");
  const notificationBox = await notificationDialog.boundingBox();
  const profileButtonBox = await page.getByRole("button", { name: "Admin" }).boundingBox();
  const notificationTextBox = await notificationDialog.getByRole("listitem").first().locator("span").boundingBox();
  const reviewButtonBox = await notificationDialog.getByRole("button", { name: "Review" }).boundingBox();
  if (!notificationBox || !profileButtonBox || !notificationTextBox || !reviewButtonBox) {
    throw new Error("Notification menu layout could not be measured.");
  }
  expect(notificationBox.y).toBeGreaterThan(profileButtonBox.y + profileButtonBox.height);
  expect(notificationTextBox.x + notificationTextBox.width).toBeLessThanOrEqual(reviewButtonBox.x);
  await notificationDialog.getByRole("button", { name: "Review" }).click();
  const maintenanceDialog = page.getByRole("dialog", { name: /Flat 101.*Maintenance Payment/ });
  await expect(maintenanceDialog.getByText("Payment history")).toBeVisible();
  await expect(maintenanceDialog.getByRole("button", { name: "Verify payment" })).toBeVisible();
  await maintenanceDialog.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "Admin" }).click();
  const profileMenu = page.getByRole("menu", { name: "Admin account" });
  await expect(profileMenu.getByRole("menuitem", { name: "Settings" })).toBeVisible();
  await expect(profileMenu.getByRole("menuitem", { name: "Sign out" })).toBeEnabled();
  await profileMenu.getByRole("menuitem", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
});

test("staff and AMC tabs show empty records and leave entry values blank", async ({ page }) => {
  await page.goto("/admin");
  await page.getByRole("button", { name: "Staff Payments", exact: true }).last().click();
  await page.getByRole("button", { name: "Record staff payment" }).click();
  await page.getByLabel("Payment type").selectOption("Dasara Mamulu");
  await expect(page.getByLabel("Amount (₹)")).toHaveValue("");
  await expect(page.getByLabel("Applicable festival")).toHaveValue("");
  await expect(page.getByLabel("Payment date")).toHaveValue("");
  await expect(page.getByText("No staff payment records have been saved.")).toBeVisible();

  await page.getByRole("button", { name: "AMC / Services", exact: true }).last().click();
  await page.getByRole("button", { name: "Add AMC Payment" }).click();
  await expect(page.getByLabel("Link contract")).toHaveValue("");
  await expect(page.getByLabel("Amount paid (₹)")).toHaveValue("");
  await expect(page.getByLabel("Payment date")).toHaveValue("");
  await expect(page.getByText("No service contracts have been saved.")).toBeVisible();
});

test("document register starts empty and mobile layout fits the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "More modules", exact: true }).click();
  await page.getByRole("button", { name: "Documents", exact: true }).last().click();
  await expect(page.getByRole("heading", { name: "Document Register" })).toBeVisible();
  await page.getByLabel("Category").selectOption("Festival");
  await expect(page.getByText("No documents match these filters.")).toBeVisible();
  await expect(page.getByText("Diwali Mamulu", { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
