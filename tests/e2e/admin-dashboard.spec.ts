import { expect, test, type Page } from "@playwright/test";
import ExcelJS from "exceljs";

const flatNumbers = Array.from({ length: 5 }, (_, floorIndex) =>
  Array.from({ length: 4 }, (_, flatIndex) => `${5 - floorIndex}0${flatIndex + 1}`),
).flat();

function contrastRatio(foreground: string, background: string) {
  const luminance = (color: string) => {
    const channels = color.match(/\d+/g)?.slice(0, 3).map(Number) ?? [];
    if (channels.length !== 3) throw new Error(`Unexpected computed color: ${color}`);
    return channels
      .map(channel => channel / 255)
      .map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
      .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
  };
  const foregroundLuminance = luminance(foreground);
  const backgroundLuminance = luminance(background);
  return (Math.max(foregroundLuminance, backgroundLuminance) + 0.05)
    / (Math.min(foregroundLuminance, backgroundLuminance) + 0.05);
}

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
  await page.route("**/api/admin/financial-summary**", route => route.fulfill({
    json: { summary: {
      month: new URL(route.request().url()).searchParams.get("month"),
      openingPaise: "0", maintenanceReceivedPaise: "0", otherIncomePaise: "0", expensesPaise: "0", closingPaise: "0",
    } },
  }));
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
      if (body.action === "clear_unverified" && body.confirmText === "CLEAR SUBMITTED MAINTENANCE") {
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
  const resetDetails: { email?: string; redirect: string | null } = { redirect: null };
  await page.route("**/auth/v1/recover**", async route => {
    resetDetails.email = (route.request().postDataJSON() as { email?: string }).email;
    resetDetails.redirect = new URL(route.request().url()).searchParams.get("redirect_to");
    await route.fulfill({ status: 200, json: {} });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Admin Login" })).toBeVisible();
  await expect(page.getByText("Sign in to manage society operations")).toBeVisible();
  await expect(page.getByLabel("Email address")).toBeVisible();
  const password = page.getByRole("textbox", { name: "Password" });
  await expect(password).toBeVisible();
  await expect(password).toHaveAttribute("type", "password");
  await expect(page.getByRole("checkbox", { name: "Remember me" })).toBeVisible();
  await page.getByLabel("Email address").fill("admin@example.com");
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await expect(page.getByRole("status")).toContainText("If an account exists for this email, a password reset link has been sent.");
  expect(resetDetails.email).toBe("admin@example.com");
  expect(resetDetails.redirect).toContain("/admin?recovery=1");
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
  await page.route("**/api/admin/financial-summary**", route => route.fulfill({
    json: { summary: {
      month: new URL(route.request().url()).searchParams.get("month"),
      openingPaise: "5000000", maintenanceReceivedPaise: "3600000", otherIncomePaise: "500000",
      expensesPaise: "2850000", closingPaise: "6250000",
    } },
  }));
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
  await page.route("**/api/admin/expenses", route => route.fulfill({ json: { expenses: [] } }));
  await page.goto("/admin");
  await page.getByLabel("Reporting year", { exact: true }).selectOption("2026");
  await page.getByLabel("Reporting month", { exact: true }).selectOption("12");
  const cards = page.locator("article[class*='summaryCard']");
  await expect(cards).toHaveCount(5);
  await expect(cards.nth(0)).toContainText("November 2026 Balance");
  await expect(cards.nth(0)).toContainText("₹50,000");
  await expect(cards.nth(1)).toContainText("December Maintenance Received");
  await expect(cards.nth(1)).toContainText("₹36,000");
  await expect(cards.nth(2)).toContainText("Bank Interest Received");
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

  const reportingMonth = page.getByLabel("Reporting month", { exact: true });
  const januaryRequest = page.waitForRequest("**/api/public/financial?month=01&year=2026");
  await reportingMonth.selectOption("1");
  await januaryRequest;
  await expect(cards.nth(0)).toContainText("December 2025 Balance");
  await expect(cards.nth(1)).toContainText("January Maintenance Received");
  await expect(cards.nth(3)).toContainText("January Expenses");
  await page.getByRole("button", { name: "Switch language" }).click();
  await expect(cards.nth(0)).toContainText("నిల్వ");
  await expect(cards.nth(1)).toContainText("అందిన నిర్వహణ రుసుము");
  await expect(cards.nth(2)).toContainText("అందిన బ్యాంకు వడ్డీ");
  await expect(cards.nth(3)).toContainText("ఖర్చులు");
  await expect(cards.nth(4)).toContainText("మొత్తం అందుబాటు నిల్వ");
});

test("mobile dashboard updates November, December and January labels and saved account totals", async ({ page }, testInfo) => {
  await mockMaintenanceApi(page);
  await page.route("**/api/admin/expenses", route => route.fulfill({ json: { expenses: [] } }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/public/financial**", route => route.fulfill({ json: { snapshot: null, history: [] } }));
  await page.route("**/api/admin/financial-summary**", route => {
    const month = new URL(route.request().url()).searchParams.get("month");
    return route.fulfill({ json: { summary: {
      month, ...(month === "2026-11"
        ? { openingPaise: "100000", maintenanceReceivedPaise: "60000", otherIncomePaise: "0", expensesPaise: "20000", closingPaise: "140000" }
        : month === "2026-12"
          ? { openingPaise: "140000", maintenanceReceivedPaise: "80000", otherIncomePaise: "500", expensesPaise: "25000", closingPaise: "195500" }
          : { openingPaise: "0", maintenanceReceivedPaise: "0", otherIncomePaise: "0", expensesPaise: "0", closingPaise: "0" }),
    } } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin");
  const cards = page.getByRole("region", { name: "Financial summary" }).locator("article");
  const picker = page.getByRole("button", { name: "Reporting period", exact: true });
  await picker.click();
  await page.getByLabel("Reporting year", { exact: true }).selectOption("2026");
  await page.getByLabel("Reporting month", { exact: true }).selectOption("11");
  await expect(cards.nth(0)).toContainText("October 2026 Balance");
  await expect(cards.nth(0).locator("strong")).toHaveText("₹1,000");
  await expect(cards.nth(1)).toContainText("November Maintenance Received");
  await expect(cards.nth(1).locator("strong")).toHaveText("₹600");
  await expect(cards.nth(4).locator("strong")).toHaveText("₹1,400");
  await picker.click();
  await page.getByLabel("Reporting month", { exact: true }).selectOption("12");
  await expect(cards.nth(0)).toContainText("November 2026 Balance");
  await expect(cards.nth(0).locator("strong")).toHaveText("₹1,400");
  await expect(cards.nth(1)).toContainText("December Maintenance Received");
  await expect(cards.nth(1).locator("strong")).toHaveText("₹800");
  await expect(cards.nth(2).locator("strong")).toHaveText("₹5");
  await expect(cards.nth(3)).toContainText("December Expenses");
  await expect(cards.nth(3).locator("strong")).toHaveText("₹250");
  await expect(cards.nth(4).locator("strong")).toHaveText("₹1,955");
  await page.setViewportSize({ width: 390, height: 1200 });
  await page.screenshot({ path: testInfo.outputPath("december-dashboard.png"), animations: "disabled" });
  await page.setViewportSize({ width: 390, height: 844 });
  await picker.click();
  await page.getByLabel("Reporting month", { exact: true }).selectOption("1");
  await expect(cards.nth(0)).toContainText("December 2025 Balance");
  await expect(cards.nth(1)).toContainText("January Maintenance Received");
  for (const card of await cards.all()) await expect(card.locator("strong")).toHaveText("₹0");
});

test("dashboard clears failed month totals, retries and ignores an older month response", async ({ page }) => {
  await mockMaintenanceApi(page);
  await page.setViewportSize({ width: 1366, height: 900 });
  let failDecember = true;
  let decemberRequests = 0;
  let delayNovember = false;
  let releaseNovember = () => {};
  let novemberStarted = () => {};
  let novemberFinished = () => {};
  const started = new Promise<void>(resolve => { novemberStarted = resolve; });
  const finished = new Promise<void>(resolve => { novemberFinished = resolve; });
  const delayed = new Promise<void>(resolve => { releaseNovember = resolve; });
  await page.route("**/api/admin/financial-summary**", async route => {
    const month = new URL(route.request().url()).searchParams.get("month");
    const november = month === "2026-11";
    if (!november) decemberRequests += 1;
    if (november && delayNovember) { novemberStarted(); await delayed; }
    try {
      if (!november && failDecember) return await route.fulfill({ status: 503, json: { error: "Unavailable" } });
      await route.fulfill({ json: { summary: { month, openingPaise: "0", maintenanceReceivedPaise: november ? "10000" : "20000",
        otherIncomePaise: "0", expensesPaise: "0", closingPaise: november ? "10000" : "20000" } } });
    } finally {
      if (november && delayNovember) novemberFinished();
    }
  });
  await page.goto("/admin");
  const cards = page.getByRole("region", { name: "Financial summary" }).locator("article");
  await page.getByLabel("Reporting year", { exact: true }).selectOption("2026");
  const monthSelect = page.getByLabel("Reporting month", { exact: true });
  await monthSelect.selectOption("11");
  await expect(cards.nth(1).locator("strong")).toHaveText("₹100");
  await monthSelect.selectOption("12");
  await expect(page.getByRole("alert").filter({ hasText: "Dashboard totals could not be loaded." })).toBeVisible();
  for (const card of await cards.all()) await expect(card.locator("strong")).toHaveText("—");
  // The maintenance register refresh also refreshes totals. Let that initial request finish before testing Retry.
  await expect.poll(() => decemberRequests).toBeGreaterThanOrEqual(2);
  failDecember = false;
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(cards.nth(1).locator("strong")).toHaveText("₹200");
  delayNovember = true;
  await monthSelect.selectOption("11");
  await started;
  await monthSelect.selectOption("12");
  await expect(cards.nth(1).locator("strong")).toHaveText("₹200");
  releaseNovember();
  await finished;
  await expect(cards.nth(1)).toContainText("December Maintenance Received");
  await expect(cards.nth(1).locator("strong")).toHaveText("₹200");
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

test("Admin Login from the public page requires a fresh password even with an active session", async ({ page }) => {
  let releaseMaintenance = () => {};
  let markMaintenanceStarted = () => {};
  const maintenanceStarted = new Promise<void>(resolve => { markMaintenanceStarted = resolve; });
  const pendingMaintenance = new Promise<void>(resolve => { releaseMaintenance = resolve; });
  await page.route("**/api/admin/maintenance**", async route => {
    if (route.request().method() !== "GET") return route.continue();
    markMaintenanceStarted();
    await pendingMaintenance;
    return route.fulfill({
      json: { month: "2026-12", apartmentName: "MY ABODE THE SIRIUS", userId: "admin-1", flats: [] },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Admin Login" }).first().click();
  try {
    await expect(page).toHaveURL(/\/admin\?reauth=1$/);
    await maintenanceStarted;
    await expect(page.getByRole("heading", { name: "Admin Login" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Password" })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Dashboard Select Month" })).toHaveCount(0);
  } finally {
    releaseMaintenance();
  }
});

test("Dark mode keeps mobile quick action labels readable", async ({ page }) => {
  await mockMaintenanceApi(page);
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Dashboard Select Month" })).toBeVisible();
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await page.setViewportSize({ width: 390, height: 844 });

  for (const actionName of ["Add Water Tanker", "Pay Watchman"]) {
    const action = page.getByRole("button", { name: actionName });
    const colors = await action.evaluate(button => {
      const label = button.querySelector("span");
      if (!label) throw new Error("Quick action label is missing.");
      return { foreground: getComputedStyle(label).color, background: getComputedStyle(button).backgroundColor };
    });
    expect(contrastRatio(colors.foreground, colors.background), `${actionName} label contrast`).toBeGreaterThanOrEqual(4.5);
  }

  const reportingPeriod = page.getByRole("button", { name: "Reporting period" });
  const periodButtonColors = await reportingPeriod.evaluate(button => ({
    foreground: getComputedStyle(button).color,
    background: getComputedStyle(button).backgroundColor,
  }));
  expect(contrastRatio(periodButtonColors.foreground, periodButtonColors.background)).toBeGreaterThanOrEqual(4.5);
  await reportingPeriod.click();
  const monthSelect = page.getByLabel("Reporting month", { exact: true });
  await expect(monthSelect).toBeVisible();
  const monthSelectColors = await monthSelect.evaluate(select => ({
    foreground: getComputedStyle(select).color,
    background: getComputedStyle(select).backgroundColor,
  }));
  expect(contrastRatio(monthSelectColors.foreground, monthSelectColors.background)).toBeGreaterThanOrEqual(4.5);
  const quickActionNames = [
    "Add Expense",
    "Add Water Tanker",
    "Pay Watchman",
    "AMC Payment",
    "Upload Missing Bill",
    "Download Excel",
  ];
  const quickActionsSection = page.locator("section").filter({
    has: page.getByRole("heading", { name: "Quick Actions", exact: true }),
  });

  const selectorBounds = await page.locator("#reporting-period-selects").boundingBox();
  const balanceCardBounds = await page.getByRole("region", { name: "Financial summary" })
    .getByRole("article").filter({ hasText: "Overall Available Balance" }).boundingBox();
  expect(selectorBounds).not.toBeNull();
  expect(balanceCardBounds).not.toBeNull();
  expect(selectorBounds!.y + selectorBounds!.height).toBeLessThanOrEqual(balanceCardBounds!.y);

  for (const width of [768, 1366, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.getByRole("region", { name: "Financial summary" }).getByRole("article")).toHaveCount(5);
    await expect(page.getByLabel("Maintenance totals")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Important Reminders", exact: true })).toBeVisible();
    await expect(quickActionsSection.getByRole("button")).toHaveCount(6);
    for (const actionName of quickActionNames) {
      await expect(quickActionsSection.getByRole("button", { name: actionName, exact: true })).toBeVisible();
    }
    const hasHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(hasHorizontalOverflow, `${width}px viewport should not overflow horizontally`).toBe(false);
    if (width > 760) {
      await expect(page.getByLabel("Reporting month", { exact: true })).toBeVisible();
    } else {
      await expect(page.getByRole("button", { name: "Reporting period" })).toBeVisible();
    }
    if (width === 768) {
      const title = await page.getByRole("heading", { name: "Dashboard Select Month" }).boundingBox();
      const account = await page.getByRole("button", { name: "Admin account" }).boundingBox();
      const month = await page.getByLabel("Reporting month", { exact: true }).boundingBox();
      const brand = await page.getByRole("complementary").getByRole("link", { name: "My Abode The Sirius home" })
        .evaluate(element => element.scrollWidth > element.clientWidth);
      expect(title).not.toBeNull();
      expect(account).not.toBeNull();
      expect(month).not.toBeNull();
      expect(brand, "tablet sidebar brand should fit without clipping").toBe(false);
      expect(title!.x + title!.width).toBeLessThanOrEqual(account!.x);
      expect(month!.y).toBeGreaterThan(title!.y);
    }
  }
});

test("dashboard estimates maintenance collection from the configured rate before bills are generated", async ({ page }) => {
  await mockMaintenanceApi(page);
  await page.route("**/api/admin/maintenance**", async route => {
    if (route.request().method() !== "GET") return route.fallback();
    const month = new URL(route.request().url()).searchParams.get("month") ?? "2026-12";
    const flats = createMaintenanceRows().map(flat => ({
      ...flat,
      billingMonth: month,
      billed: false,
      expectedPaise: null,
      receivedPaise: "0",
      paidToDatePaise: "0",
      previousPendingPaise: "0",
      outstandingPaise: "0",
      status: "not_billed" as const,
    }));
    return route.fulfill({
      json: { month, apartmentName: "MY ABODE THE SIRIUS", userId: "admin-1", monthlyMaintenancePaise: "200000", flats },
    });
  });
  await page.goto("/admin");
  await expect(page.getByLabel("Maintenance totals")).toContainText("₹40,000");
});

test("Admin dashboard stays locked when admin access cannot be verified", async ({ page }) => {
  await page.route("**/api/admin/maintenance**", route => route.fulfill({
    status: 503,
    json: { error: { code: "maintenance_unavailable", message: "Maintenance records are unavailable." } },
  }));
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Admin Login" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "Maintenance records are unavailable." }))
    .toHaveText("Maintenance records are unavailable.");
  await expect(page.getByRole("heading", { name: "Dashboard Select Month" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Flat 501:/ })).toHaveCount(0);
});

test("authorized admin with no maintenance rows uses approved-only empty states and navigates to modules", async ({ page }) => {
  await page.route("**/api/public/financial**", route => route.fulfill({
    json: { snapshot: null, history: [], availablePeriods: [] },
  }));
  await page.route("**/api/admin/maintenance**", route => route.fulfill({
    json: { month: "2026-12", apartmentName: "MY ABODE THE SIRIUS", userId: "admin-1", flats: [] },
  }));
  await page.route("**/api/admin/expenses", route => route.fulfill({ json: { expenses: [] } }));
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Dashboard Select Month" })).toBeVisible();
  const financialCards = page.locator("section[aria-label='Financial summary'] article");
  await expect(financialCards).toHaveCount(5);
  for (const card of await financialCards.all()) await expect(card).toContainText("—");
  await expect(page.getByRole("heading", { name: "Quick Actions" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Important Reminders" })).toBeVisible();
  const reportingMonth = page.getByLabel("Reporting month", { exact: true });
  const reportingYear = page.getByLabel("Reporting year", { exact: true });
  await expect(reportingMonth.locator("option")).toHaveCount(13);
  await expect(reportingMonth.locator("option").first()).toHaveAttribute("value", "");
  await expect(reportingYear.locator("option").first()).toHaveAttribute("value", "");
  await expect(reportingYear.locator("option").nth(1)).toHaveAttribute("value", "2023");
  await expect(reportingYear.locator("option").last()).toHaveAttribute("value", String(new Date().getFullYear()));
  await reportingYear.selectOption("2023");
  await reportingMonth.selectOption("2");
  await expect(reportingMonth).toHaveValue("2");
  await expect(page.getByLabel("Reporting period")).toHaveCount(0);

  await page.getByRole("button", { name: "Expenses & Bills", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Expenses & Bills", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add Expense", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Add New Expense (with Bill)" })).toBeVisible();
  await expect(page.getByLabel("Tanker supplier")).toBeVisible();
  await page.getByLabel("Expense category").selectOption("Staff Salary");
  await expect(page.getByLabel("Salary month")).toBeVisible();
  await expect(page.getByLabel("Tanker supplier")).toHaveCount(0);

  await page.getByRole("button", { name: "Reports", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Reports View monthly accounts and download reports" })).toBeVisible();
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

test("admin mobile dashboard matches the reference and keeps reporting, actions and flat cards usable", async ({ page }, testInfo) => {
  await mockMaintenanceApi(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin");
  const dashboardHeading = page.getByRole("heading", { name: "Dashboard", exact: true });
  await expect(dashboardHeading).toBeVisible();
  const periodPicker = page.getByRole("button", { name: "Reporting period", exact: true });
  await expect(periodPicker).toHaveText("Select month & year");
  await expect(page.getByRole("heading", { name: "Quick Actions", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 1200 });
  await page.screenshot({ path: testInfo.outputPath("mobile-admin-dashboard.png"), fullPage: true, animations: "disabled" });
  await page.setViewportSize({ width: 390, height: 844 });
  const [headingBounds, pickerBounds] = await Promise.all([
    dashboardHeading.boundingBox(),
    periodPicker.boundingBox(),
  ]);
  if (!headingBounds || !pickerBounds) throw new Error("Mobile dashboard header controls are missing.");
  expect(Math.abs(headingBounds.y - pickerBounds.y)).toBeLessThan(20);
  expect(pickerBounds.x + pickerBounds.width).toBeLessThanOrEqual(380);
  await periodPicker.click();
  await page.getByLabel("Reporting month", { exact: true }).selectOption("12");
  await page.getByLabel("Reporting year", { exact: true }).selectOption("2026");
  await expect(periodPicker).toContainText("Dec 2026");
  await expect(page.getByRole("button", { name: "Switch language" })).toContainText("EN");
  await expect(page.getByRole("button", { name: "Switch language" })).toContainText("తెలుగు");
  const financialSummary = page.getByRole("region", { name: "Financial summary" });
  const summaryBounds = await financialSummary.boundingBox();
  if (!summaryBounds) throw new Error("Financial summary is missing.");
  const summaryCards = await financialSummary.locator("article").evaluateAll(elements => elements.map(element => {
    const bounds = element.getBoundingClientRect();
    return { top: bounds.top, left: bounds.left, width: bounds.width };
  }));
  expect(summaryCards).toHaveLength(5);
  expect(summaryCards[4].top).toBeLessThan(summaryCards[0].top);
  expect(summaryCards[4].left).toBeCloseTo(summaryBounds.x, 0);
  expect(summaryCards[4].width).toBeCloseTo(summaryBounds.width, 0);
  expect(summaryCards[0].top).toBeCloseTo(summaryCards[1].top, 0);
  expect(summaryCards[2].top).toBeCloseTo(summaryCards[3].top, 0);
  await expect(financialSummary.locator("article").nth(0)).toContainText("November 2026 Balance");
  await expect(financialSummary.locator("article").nth(1)).toContainText("Maintenance Received");
  await expect(financialSummary.locator("article").nth(3)).toContainText("December Expenses");
  const quickActionButtons = page.locator("section[class*='quickActionsPanel'] button:visible");
  await expect(quickActionButtons).toHaveCount(6);
  for (const action of ["Add Expense", "Add Water Tanker", "Pay Watchman", "AMC Payment", "Upload Missing Bill", "Download Excel"]) {
    await expect(page.getByRole("button", { name: action, exact: true })).toBeVisible();
  }
  const quickActions = await page.getByRole("heading", { name: "Quick Actions", exact: true })
    .locator("xpath=ancestor::section[1]").boundingBox();
  const maintenanceStatus = await page.getByRole("heading", { name: /Flat-wise Maintenance Status/ })
    .locator("xpath=ancestor::section[1]").boundingBox();
  expect(quickActions).not.toBeNull();
  expect(maintenanceStatus).not.toBeNull();
  expect(quickActions!.y).toBeLessThan(maintenanceStatus!.y);
  await page.setViewportSize({ width: 362, height: 1068 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const narrowSummaryCards = await financialSummary.locator("article").evaluateAll(elements => elements.map(element => {
    const bounds = element.getBoundingClientRect();
    return { top: bounds.top, right: bounds.right };
  }));
  expect(narrowSummaryCards[0].top).toBeCloseTo(narrowSummaryCards[1].top, 0);
  expect(narrowSummaryCards[4].right).toBeLessThanOrEqual(352);
  await expect(page.getByRole("banner").getByRole("link", { name: "My Abode The Sirius home" })).toBeVisible();
  await expect(quickActionButtons).toHaveCount(6);
  const mobileNavigation = page.getByRole("navigation", { name: "Mobile admin navigation" });
  await expect(mobileNavigation).toBeVisible();
  await expect(mobileNavigation.getByRole("button")).toHaveCount(5);
  await expect(mobileNavigation.getByRole("button", { name: "Expenses" })).toBeVisible();
  await mobileNavigation.getByRole("button", { name: "More" }).click();
  const navigationDrawer = page.getByRole("dialog", { name: "Admin navigation" });
  await expect(navigationDrawer).toBeVisible();
  await expect(navigationDrawer.getByRole("button", { name: "Close menu" })).toBeFocused();
  await navigationDrawer.getByRole("link", { name: "My Abode The Sirius home" }).focus();
  await page.keyboard.press("Shift+Tab");
  await expect(navigationDrawer.getByRole("button", { name: "Settings", exact: true })).toBeFocused();
  await navigationDrawer.getByRole("button", { name: "Close menu" }).click();
  await expect(mobileNavigation.getByRole("button", { name: "More" })).toBeFocused();
  await mobileNavigation.getByRole("button", { name: "More" }).click();
  const adminNavigation = page.getByRole("navigation", { name: "Admin navigation", exact: true });
  await expect(adminNavigation.getByRole("button")).toHaveCount(7);
  for (const item of ["Dashboard", "Maintenance", "Corpus Fund", "Expenses & Bills", "Water Tankers", "Reports", "Settings"]) {
    await expect(adminNavigation.getByRole("button", { name: item, exact: true })).toBeVisible();
  }
  await adminNavigation.getByRole("button", { name: "Maintenance" }).click();
  await page.getByRole("button", { name: /Flat 101: Unpaid/ }).click();
  await expect(page.getByRole("dialog").getByLabel("Resident Name")).toHaveValue("Fixture Resident");
  await expect(page.getByRole("dialog").getByLabel("Amount", { exact: true })).toHaveValue("₹2,000");
  await expect(page.getByRole("dialog").getByRole("button", { name: "Save Payment" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("expenses dashboard adapts across desktop, tablet, and mobile layouts", async ({ page }) => {
  await mockMaintenanceApi(page);
  await page.route("**/api/admin/expenses", route => route.fulfill({
    json: {
      expenses: [
        { id: "expense-amc", category: "amc", expenseDate: "2026-12-12", amountPaise: "250000", description: "Lift AMC", billAvailable: true, billNumber: "AMC-12", canEdit: true, canDelete: true },
        { id: "expense-staff", category: "staff_salary", expenseDate: "2026-12-10", amountPaise: "350000", description: "Watchman Salary", billAvailable: false, billNumber: null, canEdit: true, canDelete: true },
        { id: "expense-water", category: "water_tanker", expenseDate: "2026-12-08", amountPaise: "120000", description: "Water tanker", billAvailable: false, billNumber: null, canEdit: true, canDelete: true },
        { id: "expense-electricity", category: "electricity", expenseDate: "2026-12-05", amountPaise: "165000", description: "Common area electricity", billAvailable: true, billNumber: "ELEC-12", canEdit: true, canDelete: true },
        { id: "expense-other", category: "other", expenseDate: "2026-12-03", amountPaise: "80000", description: "Festival decorations", billAvailable: false, billNumber: null, canEdit: true, canDelete: true },
      ],
    },
  }));
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/admin?module=expenditure");
  await expect(page.getByRole("heading", { name: "Expenses & Bills", exact: true })).toBeVisible();
  await expect(page.getByRole("tablist", { name: "Expenses module sections" }).getByRole("tab")).toHaveCount(5);
  await expect(page.locator("article").filter({ hasText: "Utility Bills" }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: /Expense Register/ })).toBeVisible();
  await page.getByRole("tab", { name: "Utility Bills" }).click();
  await expect(page.getByRole("cell", { name: "Water tanker", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Lift AMC", exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: "All Expenses" }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.setViewportSize({ width: 980, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileNavigation = page.getByRole("navigation", { name: "Mobile admin navigation" });
  await mobileNavigation.getByRole("button", { name: "Expenses" }).click();
  await expect(page.locator("article[class*='expenseMobileRecord']")).toHaveCount(5);
  await expect(page.locator("[class*='expenseCategoryBreakdown']")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

for (const { module, title } of [
  { module: "expenditure", title: "Expenses & Bills" },
  { module: "corpus", title: "Corpus Fund" },
]) {
  test(`${title} mobile header keeps branding, title and controls separate`, async ({ page }, testInfo) => {
    await mockMaintenanceApi(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.route("**/api/admin/expenses", route => route.fulfill({ json: { expenses: [] } }));
    await page.route("**/api/admin/settings/corpus-fund**", route => route.fulfill({
      json: { month: "2026-12", ratePaisePerSqFt: "5000", flats: [], collections: [], expenses: [] },
    }));
    await page.setViewportSize({ width: 362, height: 844 });
    await page.goto(`/admin?module=${module}`);
    const header = page.getByRole("banner");
    await expect(header.getByRole("heading", { name: title, exact: true })).toBeVisible();

    for (const language of ["en", "te"]) {
      for (const width of [320, 362, 390, 760]) {
        await page.setViewportSize({ width, height: 844 });
        const layout = await header.evaluate(element => {
          const rect = (selector: string) => {
            const target = element.querySelector<HTMLElement>(selector)!;
            const bounds = target.getBoundingClientRect();
            return { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom,
              clipped: target.scrollWidth > target.clientWidth + 1 };
          };
          return {
            menu: rect("button[class*='menuButton']"),
            brand: rect("a[class*='mobileBrand']"),
            brandText: rect("a[class*='mobileBrand'] > span"),
            actions: rect("div[class*='topActions']"),
            heading: rect("h1"),
            title: rect("h1 b"),
            overflow: document.documentElement.scrollWidth > window.innerWidth,
          };
        });
        expect(layout.menu.right).toBeLessThanOrEqual(layout.brand.left);
        expect(layout.brand.right).toBeLessThanOrEqual(layout.actions.left);
        expect(layout.heading.top).toBeGreaterThanOrEqual(Math.max(layout.brand.bottom, layout.actions.bottom));
        expect(layout.title.right).toBeLessThanOrEqual(width - 7);
        expect(layout.brandText.clipped).toBe(false);
        expect(layout.overflow).toBe(false);
        if (width === 362) {
          await page.screenshot({ path: testInfo.outputPath(`${module}-mobile-${language}.png`), animations: "disabled" });
        }
      }
      if (language === "en") await header.getByRole("button", { name: "Switch language" }).click();
    }
    await header.locator("button[class*='profileButton']").click();
    await expect(page.getByRole("menu").getByRole("menuitem")).toHaveCount(3);
  });
}

test("admin dashboard and expense form fit an intermediate tablet viewport", async ({ page }) => {
  await mockMaintenanceApi(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 980, height: 900 });
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Dashboard Select Month" })).toBeVisible();
  const firstMetric = await page.locator("section[aria-label='Financial summary'] article").first().boundingBox();
  expect(firstMetric).not.toBeNull();
  for (const card of await page.locator("section[aria-label='Financial summary'] article").all()) {
    expect((await card.boundingBox())?.y).toBe(firstMetric?.y);
  }
  const floorPanel = await page.getByRole("heading", { name: /Flat-wise Maintenance Status/ }).locator("xpath=ancestor::section[1]").boundingBox();
  const summaryPanel = await page.getByRole("heading", { name: "Quick Actions" }).locator("xpath=ancestor::section[1]").boundingBox();
  expect(floorPanel).not.toBeNull();
  expect(summaryPanel).not.toBeNull();
  expect(summaryPanel?.y).toBe(floorPanel?.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Expenses & Bills", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Expenses & Bills", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Expense Register" })).toBeVisible();
  await page.getByRole("button", { name: "Add Expense" }).click();
  await expect(page.getByRole("heading", { name: "Add New Expense (with Bill)" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("admin workspace switches to Telugu", async ({ page }) => {
  await mockMaintenanceApi(page);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Switch language" }).click();
  await expect(page.getByRole("heading", { name: "డాష్‌బోర్డ్ నెలను ఎంచుకోండి" })).toBeVisible();
  await expect(page.getByText("నమూనా గణాంకాలు · డిజైన్ ప్రివ్యూ")).toHaveCount(0);
  await page.getByRole("button", { name: "నిర్వహణ", exact: true }).last().click();
  await expect(page.getByRole("heading", { name: "నెలవారీ నిర్వహణ రుసుము రిజిస్టర్" })).toBeVisible();
  await expect(page.getByRole("button", { name: "చెల్లింపును నమోదు చేయండి" })).toBeVisible();
});

test("admin sidebar contains only the seven primary sections", async ({ page }) => {
  await mockMaintenanceApi(page);
  await page.goto("/admin");
  const brandName = page.locator('[data-slot="sidebar"] a[aria-label="My Abode The Sirius home"] > span:last-child');
  await expect(brandName.locator("b")).toBeVisible();
  await expect(brandName.locator("small")).toBeVisible();
  const sections = [
    "Dashboard",
    "Maintenance",
    "Corpus Fund",
    "Expenses & Bills",
    "Water Tankers",
    "Reports",
    "Settings",
  ];
  for (const section of sections) {
    await expect(page.getByRole("button", { name: section, exact: true }).first()).toBeVisible();
  }
  const sidebar = page.getByRole("navigation", { name: "Admin navigation" });
  await expect(sidebar.getByRole("button")).toHaveCount(7);
  await expect(page.getByRole("button", { name: "Dashboard", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: "More modules", exact: true })).toHaveCount(0);
  await expect(sidebar.getByRole("button", { name: "Staff Payments", exact: true })).toHaveCount(0);
  await expect(sidebar.getByRole("button", { name: "AMC & Services", exact: true })).toHaveCount(0);
});

test("Corpus Fund records partial collections and categorized expenses separately from maintenance", async ({ page }) => {
  await mockMaintenanceApi(page);
  let collected = false;
  let receivedPaise = "0";
  let submittedCollection: Record<string, unknown> | null = null;
  let savedExpenses: Record<string, unknown>[] = [];
  const contribution = {
    id: "20000000-0000-4000-8000-000000000101",
    flat_id: "00000000-0000-4000-8000-000000000101",
    receivedDate: "2026-12-12",
    amountPaise: receivedPaise,
    paymentMode: "bank_transfer",
    remarks: "First installment",
  };
  const areasBySeries: Record<string, number> = { "01": 1200, "02": 1440, "03": 1500, "04": 1200 };
  const flats = () => flatNumbers.map(flatNumber => {
    const areaSqFt = areasBySeries[flatNumber.slice(-2)];
    const flatId = `00000000-0000-4000-8000-${flatNumber.padStart(12, "0")}`;
    return {
      flatId,
      flatNumber,
      floorNumber: Number(flatNumber[0]),
      areaSqFt,
      contributionPaise: String(areaSqFt * 5000),
      collection: collected && flatNumber === "101" ? { amountPaise: receivedPaise } : null,
    };
  });
  await page.route("**/api/admin/settings/corpus-fund**", async route => {
    const request = route.request();
    if (request.method() === "POST") {
      const body = request.postDataJSON() as Record<string, unknown>;
      if (body.kind === "expense") {
        const expense = {
          id: "30000000-0000-4000-8000-000000000101",
          expenseDate: body.expenseDate,
          category: body.category,
          description: body.description,
          amountPaise: body.amountPaise,
          paymentMode: body.paymentMode,
        };
        savedExpenses = [expense];
        return route.fulfill({ json: { saved: true, expenseId: expense.id } });
      }
      submittedCollection = body;
      receivedPaise = String(body.amountPaise);
      contribution.receivedDate = String(body.receivedDate);
      contribution.paymentMode = String(body.paymentMode);
      contribution.remarks = typeof body.remarks === "string" ? body.remarks : "";
      collected = true;
      return route.fulfill({ json: { saved: true, collectionId: contribution.id, amountPaise: receivedPaise } });
    }
    if (request.method() === "PATCH") {
      const body = request.postDataJSON() as Record<string, unknown>;
      if (body.kind === "collection") {
        receivedPaise = String(body.amountPaise);
        contribution.receivedDate = String(body.recordDate);
        contribution.paymentMode = String(body.paymentMode);
        contribution.remarks = typeof body.remarks === "string" ? body.remarks : "";
      } else {
        savedExpenses = savedExpenses.map(expense => expense.id === body.recordId
          ? {
            ...expense,
            expenseDate: body.recordDate,
            category: body.category,
            description: body.description,
            amountPaise: body.amountPaise,
            paymentMode: body.paymentMode,
          }
          : expense);
      }
      return route.fulfill({ json: { updated: true } });
    }
    if (request.method() === "DELETE") {
      const body = request.postDataJSON() as Record<string, unknown>;
      if (body.kind === "collection") collected = false;
      else savedExpenses = savedExpenses.filter(expense => expense.id !== body.recordId);
      return route.fulfill({ json: { deleted: true } });
    }
    return route.fulfill({
      json: {
        month: new URL(request.url()).searchParams.get("month"),
        ratePaisePerSqFt: "5000",
        flats: flats(),
        collections: collected ? [{ ...contribution, amountPaise: receivedPaise, flatNumber: "101" }] : [],
        expenses: savedExpenses,
      },
    });
  });
  await page.goto("/admin");
  await page.getByRole("button", { name: "Corpus Fund", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Corpus Fund", exact: true })).toBeVisible();
  const summary = page.getByLabel("Corpus Fund summary");
  const flat101 = page.getByRole("button", { name: "Record Corpus Fund collection for flat 101" });
  await expect(summary.locator("article")).toHaveCount(4);
  await expect(summary.getByText("₹13,35,000")).toBeVisible();
  await expect(flat101).toContainText("101 · 2BHK");
  await expect(flat101).toContainText("1,200 sq ft");
  await expect(flat101).toContainText("Total Amount: ₹60,000.00");
  await expect(page.getByText("₹50.00 / sq ft").first()).toBeVisible();
  await expect(page.getByText("Set area / rate")).toHaveCount(0);
  await expect(page.getByText("20 Flats", { exact: true })).toBeVisible();
  const flatGrid = page.locator("#corpus-flat-grid");
  for (const floor of [1, 2, 3, 4, 5]) {
    await expect(flatGrid.getByText(`Floor ${floor}`, { exact: true })).toBeVisible();
  }
  await expect(page.getByRole("button", { name: /401/ })).toBeVisible();
  await expect(page.getByText("Loading Corpus Fund records…")).toHaveCount(0);
  await expect(page.getByLabel("Month", { exact: true })).toBeEnabled();
  await expect(page.getByLabel("Year", { exact: true })).toBeEnabled();
  await flat101.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Add Corpus Collection / Expense" })).toBeVisible();
  await expect(dialog.getByLabel("Corpus Amount (₹)")).toHaveValue("₹60,000");
  await expect(dialog.getByLabel("Payment Received (₹)")).toHaveValue("");
  await dialog.getByLabel("Payment Received (₹)").fill("30000");
  await dialog.getByLabel("Remarks (optional)").fill("First installment");
  await dialog.getByRole("button", { name: "Save & Add Another" }).click();
  await expect(page.getByRole("status").filter({ hasText: "received from flat 101" })).toBeVisible();
  await expect(dialog.getByLabel("Flat / Unit")).toHaveValue("00000000-0000-4000-8000-000000000102");
  await expect(flat101).toContainText("Received: ₹30,000.00");
  await expect(flat101).toContainText("Balance: ₹30,000.00");
  await expect.poll(() => submittedCollection).toMatchObject({
    flatId: contribution.flat_id,
    billingMonth: expect.stringMatching(/^\d{4}-(0[1-9]|1[0-2])$/),
    receivedDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    paymentMode: "bank_transfer",
    amountPaise: "3000000",
    remarks: "First installment",
  });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  const recentTransactions = page.locator("[class*='corpusPanel']")
    .filter({ has: page.getByRole("heading", { name: "Recent Corpus Transactions" }) });
  await expect(recentTransactions.getByRole("row").nth(1)).toContainText("101");
  await recentTransactions.getByRole("button", { name: "Edit Corpus Fund record 101" }).click();
  const collectionEditDialog = page.getByRole("dialog");
  await expect(collectionEditDialog.getByRole("heading", { name: "Edit Corpus Collection" })).toBeVisible();
  await expect(collectionEditDialog.getByLabel("Payment Received (₹)")).toHaveValue("30000.00");
  await collectionEditDialog.getByLabel("Payment Received (₹)").fill("25000");
  await collectionEditDialog.getByRole("button", { name: "Save Changes" }).click();
  await expect(flat101).toContainText("Received: ₹25,000.00");
  await recentTransactions.getByRole("button", { name: "Delete Corpus Fund record 101" }).click();
  const deleteCollectionDialog = page.getByRole("dialog", { name: "Delete Corpus Fund record?" });
  await deleteCollectionDialog.getByRole("button", { name: "Delete Record" }).click();
  await expect(recentTransactions.getByText("No Corpus Fund transactions recorded for this month.")).toBeVisible();
  await flat101.click();
  const saveCloseDialog = page.getByRole("dialog");
  await saveCloseDialog.getByLabel("Payment Received (₹)").fill("20000");
  await saveCloseDialog.getByRole("button", { name: "Save & Close" }).click();
  await expect(saveCloseDialog).toHaveCount(0);
  await expect(recentTransactions.getByRole("row").nth(1)).toContainText("101");
  await recentTransactions.getByRole("button", { name: "Delete Corpus Fund record 101" }).click();
  const cleanupCollectionDialog = page.getByRole("dialog", { name: "Delete Corpus Fund record?" });
  await cleanupCollectionDialog.getByRole("button", { name: "Delete Record" }).click();
  await expect(recentTransactions.getByText("No Corpus Fund transactions recorded for this month.")).toBeVisible();
  await page.getByRole("button", { name: "Add Corpus Expense" }).click();
  const expenseDialog = page.getByRole("dialog");
  await expenseDialog.getByLabel("Expense Category").selectOption("security");
  await expenseDialog.getByLabel("Description / Work Details").fill("Security gate repair");
  await expenseDialog.getByLabel("Amount (₹)").fill("100");
  await expenseDialog.getByRole("button", { name: "Save & Add Another" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Corpus Fund expense recorded." })).toBeVisible();
  await expect(expenseDialog).toBeVisible();
  await expenseDialog.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "View All" }).last().click();
  await expect(page.getByText("Security gate repair", { exact: true }).first()).toBeVisible();
  const expensesByCategory = page.locator("[class*='corpusPanel']")
    .filter({ has: page.getByRole("heading", { name: "Corpus Expense Summary" }) });
  await expect(expensesByCategory.getByText("Security", { exact: true }).first()).toBeVisible();
  await expect(expensesByCategory.getByText("₹100.00", { exact: true }).first()).toBeVisible();
  await recentTransactions.getByRole("button", { name: "Edit Corpus Fund record Security gate repair" }).click();
  const expenseEditDialog = page.getByRole("dialog");
  await expect(expenseEditDialog.getByRole("heading", { name: "Edit Corpus Expense" })).toBeVisible();
  await expenseEditDialog.getByLabel("Description / Work Details").fill("Updated security gate repair");
  await expenseEditDialog.getByRole("button", { name: "Save Changes" }).click();
  await expect(recentTransactions.getByText("Updated security gate repair", { exact: true })).toBeVisible();
  await recentTransactions.getByRole("button", { name: "Delete Corpus Fund record Updated security gate repair" }).click();
  const deleteExpenseDialog = page.getByRole("dialog", { name: "Delete Corpus Fund record?" });
  await deleteExpenseDialog.getByRole("button", { name: "Delete Record" }).click();
  await expect(recentTransactions.getByText("No Corpus Fund transactions recorded for this month.")).toBeVisible();
  await expect(page).toHaveURL(/module=corpus/);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Corpus Fund", exact: true })).toBeVisible();
});

test("Corpus Fund flat click guides Admin to settings when the rate is not configured", async ({ page }) => {
  await mockMaintenanceApi(page);
  const areasBySeries: Record<string, number> = { "01": 1200, "02": 1440, "03": 1500, "04": 1200 };
  await page.route("**/api/admin/settings/corpus-fund**", route => route.fulfill({
    json: {
      month: "2026-12",
      ratePaisePerSqFt: "0",
      flats: flatNumbers.map(flatNumber => ({
        flatId: `00000000-0000-4000-8000-${flatNumber.padStart(12, "0")}`,
        flatNumber,
        floorNumber: Number(flatNumber[0]),
        areaSqFt: areasBySeries[flatNumber.slice(-2)],
        contributionPaise: "0",
        collection: null,
      })),
      collections: [],
      expenses: [],
    },
  }));
  await page.goto("/admin");
  await page.getByRole("button", { name: "Corpus Fund", exact: true }).click();
  const flat101 = page.getByRole("button", { name: "Record Corpus Fund collection for flat 101" });
  await flat101.click();
  await expect(page.getByRole("status").filter({
    hasText: "Set a positive Corpus Fund rate and confirm flat areas in Settings before adding a collection.",
  })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open Settings" })).toBeVisible();
});

test("Corpus Fund keeps the entry open and explains the required migration when save fails", async ({ page }) => {
  await mockMaintenanceApi(page);
  const areasBySeries: Record<string, number> = { "01": 1200, "02": 1440, "03": 1500, "04": 1200 };
  await page.route("**/api/admin/settings/corpus-fund**", route => {
    if (route.request().method() === "POST") {
      return route.fulfill({
        status: 503,
        json: {
          error: {
            code: "corpus_fund_migration_missing",
            message: "Apply supabase/migrations/20261212170000_corpus_fund_installments_and_categories.sql to this Supabase project, then retry.",
          },
        },
      });
    }
    return route.fulfill({
      json: {
        month: "2026-12",
        ratePaisePerSqFt: "5000",
        flats: flatNumbers.map(flatNumber => ({
          flatId: `00000000-0000-4000-8000-${flatNumber.padStart(12, "0")}`,
          flatNumber,
          floorNumber: Number(flatNumber[0]),
          areaSqFt: areasBySeries[flatNumber.slice(-2)],
          contributionPaise: String(areasBySeries[flatNumber.slice(-2)] * 5000),
          collection: null,
        })),
        collections: [],
        expenses: [],
      },
    });
  });
  await page.goto("/admin");
  await page.getByRole("button", { name: "Corpus Fund", exact: true }).click();
  await page.getByRole("button", { name: "Record Corpus Fund collection for flat 101" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Payment Received (₹)").fill("30000");
  await dialog.getByRole("button", { name: "Save & Close" }).click();
  await expect(dialog.getByRole("alert")).toContainText("20261212170000_corpus_fund_installments_and_categories.sql");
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
  await page.getByLabel("Reporting year", { exact: true }).selectOption("2026");
  await page.getByLabel("Reporting month", { exact: true }).selectOption("12");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole("navigation", { name: "Mobile admin navigation" })).toBeHidden();
  const apartmentCard = page.locator("article[class*='apartmentCard']");
  const flatConfigurationCard = page.locator("article[class*='flatCard']");
  const desktopApartmentBounds = await apartmentCard.boundingBox();
  const desktopFlatBounds = await flatConfigurationCard.boundingBox();
  expect(desktopApartmentBounds).not.toBeNull();
  expect(desktopFlatBounds).not.toBeNull();
  expect(Math.abs(desktopApartmentBounds!.y - desktopFlatBounds!.y)).toBeLessThan(3);
  const alert = page.getByRole("region", { name: "Settings" }).getByRole("alert");
  await expect(alert).toContainText("20261208140000_persistent_apartment_settings.sql");
  await expect(alert).toContainText("Displayed values are reference defaults and have not been saved.");
  const settingsUrl = page.url();
  const settingsTabs = page.getByRole("tab");
  await expect(settingsTabs).toHaveCount(5);
  for (const [label, heading] of [
    ["General", "General Settings"],
    ["Maintenance", "Maintenance Settings"],
    ["Notifications", "Notification Settings"],
    ["Users & Access", "Users & Access"],
    ["System", "System Settings"],
  ]) {
    const tab = page.getByRole("tab", { name: label, exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    const tabId = await tab.getAttribute("id");
    if (!tabId) throw new Error(`Settings tab "${label}" has no id.`);
    await expect(page.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", tabId);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    expect(page.url()).toBe(settingsUrl);
  }
  await page.getByRole("tab", { name: "General", exact: true }).focus();
  await page.keyboard.press("End");
  await expect(page.getByRole("tab", { name: "System", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(page.getByRole("tab", { name: "General", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("navigation", { name: "Mobile admin navigation" })).toBeVisible();
  const mobileApartmentBounds = await apartmentCard.boundingBox();
  const mobileFlatBounds = await flatConfigurationCard.boundingBox();
  expect(mobileApartmentBounds).not.toBeNull();
  expect(mobileFlatBounds).not.toBeNull();
  expect(mobileFlatBounds!.y).toBeGreaterThan(mobileApartmentBounds!.y + mobileApartmentBounds!.height);
  await page.getByRole("tab", { name: "Maintenance", exact: true }).click();
  await expect(page.getByLabel("Monthly Maintenance Amount (₹) *")).toHaveValue("");
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => settingsLoads).toBe(6);
  await page.getByRole("tab", { name: "Users & Access", exact: true }).click();
  const passwordCard = page.locator("article[class*='securityCard']");
  await expect(passwordCard.getByRole("heading", { name: "Change Password" })).toBeVisible();
  await passwordCard.getByLabel("New password", { exact: true }).fill("NewStrongPassword123!");
  await passwordCard.getByLabel("Confirm new password", { exact: true }).fill("DifferentPassword123!");
  await passwordCard.getByRole("button", { name: "Update Password" }).click();
  await expect(passwordCard.getByRole("alert")).toContainText("New passwords do not match.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("Corpus Fund schema failures do not block Settings or replace saved values on transient refresh errors", async ({ page }) => {
  await mockMaintenanceApi(page);
  let settingsLoads = 0;
  await page.route("**/api/admin/settings/backups", route => route.fulfill({
    json: { walgEnabled: false, pitrEnabled: false, latestBackup: null },
  }));
  await page.route("**/api/admin/settings/corpus-fund**", route => route.fulfill({
    status: 503,
    json: { error: { code: "corpus_fund_lookup_failed", message: "Apply supabase/migrations/20261212130000_corpus_fund_per_square_foot.sql to this Supabase project, then retry." } },
  }));
  await page.route("**/api/admin/settings", async route => {
    settingsLoads += 1;
    if (settingsLoads === 1) {
      return route.fulfill({
        json: {
          settings: {
            name: "MY ABODE THE SIRIUS",
            location: "Suryodhaya colony,Bandlaguda Jagir Hyderabad",
            monthlyRatePaise: "200000",
            effectiveFrom: "2026-12",
            autoCreateMonthlyBills: true,
            financialYearStart: "2026-04-01",
            notificationPreferences: {
              maintenanceDue: true,
              expenseApproval: false,
              amcRenewal: true,
              monthlyAccount: true,
              generalNotices: true,
            },
            whatsappRemindersEnabled: false,
            whatsappReminderDays: 3,
            whatsappIncludePendingFlats: true,
          },
          users: [],
          userDirectoryMessage: null,
          currentUserId: "admin-1",
          currentUserRole: "admin",
        },
      });
    }
    return route.fulfill({
      status: 503,
      json: { error: { code: "temporary_failure", message: "Settings refresh temporarily unavailable." } },
    });
  });

  await page.goto("/admin");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Maintenance", exact: true }).click();
  await expect(page.getByLabel("Monthly Maintenance Amount (₹) *")).toHaveValue("2000.00");
  await page.getByRole("tab", { name: "Maintenance", exact: true }).click();
  await expect(page.getByText(/20261212130000_corpus_fund_per_square_foot\.sql/)).toBeVisible();
  await expect(page.getByText("Displayed values are reference defaults and have not been saved.")).toHaveCount(0);

  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => settingsLoads).toBeGreaterThanOrEqual(4);
  await expect(page.getByLabel("Monthly Maintenance Amount (₹) *")).toHaveValue("2000.00");
  await expect(page.getByText("Previously loaded values remain available.")).toBeVisible();
});

test("Corpus Fund flat area edits follow the apartment's bedroom-series layout", async ({ page }) => {
  await mockMaintenanceApi(page);
  const areasBySeries: Record<string, number> = { "01": 1200, "02": 1440, "03": 1500, "04": 1200 };
  const flats = Array.from({ length: 5 }, (_, floorIndex) => [1, 2, 3, 4].map(series => {
    const floor = 5 - floorIndex;
    const flatNumber = `${floor}0${series}`;
    return {
      flatId: `00000000-0000-4000-8000-${flatNumber.padStart(12, "0")}`,
      flatNumber,
      floorNumber: floor,
      areaSqFt: areasBySeries[String(series).padStart(2, "0")],
    };
  })).flat();
  let savedAreas: { flatId: string; areaSqFt: number | null }[] = [];
  await page.route("**/api/admin/settings/backups", route => route.fulfill({
    json: { walgEnabled: false, pitrEnabled: false, latestBackup: null },
  }));
  await page.route("**/api/admin/settings", route => route.fulfill({
    json: {
      settings: {
        name: "MY ABODE THE SIRIUS",
        location: "Suryodhaya colony,Bandlaguda Jagir Hyderabad",
        monthlyRatePaise: "200000",
        effectiveFrom: "2026-12",
        autoCreateMonthlyBills: true,
        financialYearStart: "2026-04-01",
        notificationPreferences: {
          maintenanceDue: true,
          expenseApproval: false,
          amcRenewal: true,
          monthlyAccount: true,
          generalNotices: true,
        },
        whatsappRemindersEnabled: false,
        whatsappReminderDays: 3,
        whatsappIncludePendingFlats: true,
      },
      users: [],
      userDirectoryMessage: null,
      currentUserId: "admin-1",
      currentUserRole: "admin",
    },
  }));
  await page.route("**/api/admin/settings/corpus-fund**", async route => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as { flatAreas: typeof savedAreas };
      savedAreas = body.flatAreas;
      return route.fulfill({ json: { saved: true } });
    }
    return route.fulfill({
      json: {
        month: "2026-12",
        ratePaisePerSqFt: "0",
        flats: flats.map(flat => ({ ...flat, contributionPaise: "0", collection: null })),
        collections: [],
        expenses: [],
      },
    });
  });

  await page.goto("/admin");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Maintenance", exact: true }).click();
  await expect(page.getByText("3BHK · Series 02").first()).toBeVisible();
  for (const seriesLabel of [
    "2BHK · Series 01 area in square feet",
    "3BHK · Series 02 area in square feet",
    "3BHK · Series 03 area in square feet",
    "2BHK · Series 04 area in square feet",
  ]) {
    await expect(page.getByLabel(seriesLabel)).toHaveCount(1);
  }
  await expect(page.getByLabel("3BHK · Series 02 area in square feet")).toHaveValue("1440");
  await page.getByLabel("3BHK · Series 02 area in square feet").fill("1555");
  await expect(page.getByLabel("3BHK · Series 02 area in square feet")).toHaveValue("1555");
  await expect(page.getByLabel("2BHK · Series 01 area in square feet")).toHaveValue("1200");
  await page.getByRole("button", { name: "Save Corpus Fund Settings" }).click();
  await expect(page.getByText(/Corpus Fund rate and flat areas saved/)).toBeVisible();
  await expect.poll(() => savedAreas.length).toBe(20);
  const updatedSeries = savedAreas
    .filter(area => flats.find(flat => flat.flatId === area.flatId)?.flatNumber.endsWith("02"))
    .map(area => area.areaSqFt);
  expect(updatedSeries).toEqual([1555, 1555, 1555, 1555, 1555]);
});

test("saved maintenance rate syncs to both pages and payment saves mark the amount received", async ({ page }) => {
  const maintenanceApi = await mockMaintenanceApi(page);
  let apartmentName = "MY ABODE THE SIRIUS";
  let monthlyRatePaise = "200000";
  const settings = () => ({
    name: apartmentName,
    location: "Suryodhaya colony,Bandlaguda Jagir Hyderabad",
    monthlyRatePaise,
    effectiveFrom: "2026-12",
    autoCreateMonthlyBills: true,
    financialYearStart: "2026-04-01",
    notificationPreferences: {
      maintenanceDue: true,
      amcRenewal: true,
      monthlyAccount: true,
      generalNotices: true,
    },
    whatsappRemindersEnabled: false,
    whatsappReminderDays: 3,
    whatsappIncludePendingFlats: true,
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
  await page.getByRole("tab", { name: "Maintenance", exact: true }).click();
  await page.getByLabel("Monthly Maintenance Amount (₹) *").fill("4000");
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved to the shared apartment database." })).toBeVisible();

  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await page.getByLabel("Reporting year", { exact: true }).selectOption("2026");
  await page.getByLabel("Reporting month", { exact: true }).selectOption("12");
  await expect(page.locator("p").filter({ hasText: "Monthly Maintenance:" })).toContainText("₹4,000.00");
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
  await expect(dialog.getByRole("status").filter({ hasText: "Payment recorded." })).toBeVisible();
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
  await expect(dialog.getByRole("status").filter({ hasText: "Payment recorded." })).toBeVisible();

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
  await page.getByRole("tab", { name: "Maintenance", exact: true }).click();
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

test("expense form validates details, uploads and exact live tanker totals before saving", async ({ page }) => {
  await mockMaintenanceApi(page);
  let writes = 0;
  await page.route("**/api/admin/expenses", route => {
    if (route.request().method() !== "GET") writes += 1;
    return route.fulfill({ json: { expenses: [] } });
  });
  await page.goto("/admin");
  await page.getByRole("button", { name: "Add Expense", exact: true }).click();
  await page.getByLabel("Quantity (litres)").fill("10000");
  const count = page.getByLabel("Number of tankers");
  const rate = page.getByLabel("Rate per tanker (₹)");
  const amount = page.getByLabel("Total Amount (₹)");
  await rate.fill("4500.25");
  await count.fill("2");
  await expect(amount).toHaveValue("9000.5");
  await count.fill("3");
  await expect(amount).toHaveValue("13500.75");
  await count.fill("1.5");
  await page.getByLabel("Tanker supplier").fill("   ");
  const upload = page.getByLabel("Upload Bill / Invoice");
  await upload.setInputFiles({ name: "bill.txt", mimeType: "text/plain", buffer: Buffer.from("unsupported") });
  await page.getByRole("button", { name: "Save Expense", exact: true }).click();
  await expect(page.getByTestId("form-errors")).toContainText("Enter a whole number.");
  await expect(page.getByTestId("form-errors")).toContainText("This field is required.");
  await expect(page.getByTestId("form-errors")).toContainText("Choose a supported file type.");
  expect(writes).toBe(0);
  await count.fill("2");
  await page.getByLabel("Tanker supplier").fill("Water supplier");
  await upload.setInputFiles({ name: "bill.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 fixture") });
  await expect(page.getByTestId("form-errors")).toHaveCount(0);
  await expect(amount).toHaveValue("9000.5");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("expense entry posts directly and preserves private attachments", async ({ page }) => {
  const submissions: string[] = [];
  let saved = false;
  let savedExpenseDate = "2026-12-10";
  await page.route("**/api/admin/expenses", async route => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        status: 200,
        json: {
          expenses: saved ? [{
            id: "c2d81770-40f3-4f2e-b3df-c2ed474fc292",
            category: "water_tanker",
            expenseDate: savedExpenseDate,
            amountPaise: "900000",
            description: "Monthly water delivery",
            billAvailable: true,
            billNumber: null,
            tankerQuantity: "10000.00",
            tankerCount: 2,
            tankerSupplier: "Test Water Supplier",
            tankerRatePaise: "450000",
            canEdit: true,
            canDelete: true,
          }] : [],
        },
      });
      return;
    }
    submissions.push(route.request().postDataBuffer()?.toString("utf8") ?? "");
    saved = true;
    await route.fulfill({ status: 201, json: { expenseId: `expense-${submissions.length}` } });
  });
  await mockMaintenanceApi(page);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Expenses & Bills", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Expense Register" })).toBeVisible();
  await page.getByRole("button", { name: "Add Expense" }).click();
  await expect(page.getByRole("heading", { name: "Add New Expense (with Bill)" })).toBeVisible();
  const todayInApartmentTimezone = await page.evaluate(() => {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const part = (type: string) => parts.find(item => item.type === type)?.value ?? "";
    return `${part("year")}-${part("month")}-${part("day")}`;
  });
  const expenseDateField = page.getByLabel("Expense date");
  await expect(expenseDateField).toHaveValue(todayInApartmentTimezone);
  savedExpenseDate = todayInApartmentTimezone;
  await expect(expenseDateField).not.toHaveAttribute("min");
  await expect(expenseDateField).not.toHaveAttribute("max");
  await expenseDateField.fill("2030-01-01");
  await expect(expenseDateField).toHaveValue("2030-01-01");
  await expect(page.getByRole("heading", { name: "Expense Details" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Payment Details" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Water Tanker" })).toBeChecked();
  await expect(page.getByLabel("Expense category")).toHaveValue("Water Tanker");
  const categoryGrid = page.locator('[class*="expenseCategoryGrid"]');
  const paymentOptions = page.locator('[class*="expensePaymentOptions"]');
  const expenseForm = page.locator('form[class*="expenseForm"]').first();
  const paymentModeGroup = page.getByRole("group", { name: "Payment mode *" });
  await expect(categoryGrid.locator("label")).toHaveCount(6);
  await expect(paymentModeGroup.getByRole("radio", { name: "UPI" })).toBeChecked();
  await expect(paymentModeGroup.getByRole("radio", { name: "Bank transfer" })).toBeVisible();
  await expect(paymentModeGroup.getByRole("radio", { name: "Cash" })).toBeVisible();
  for (const [width, columns] of [[1366, 6], [768, 4], [390, 2]]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => categoryGrid.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(" ").length)).toBe(columns);
    await expect.poll(() => expenseForm.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(" ").length)).toBe(1);
    await expect.poll(() => paymentOptions.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(" ").length)).toBe(3);
    await expect.poll(() => paymentOptions.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 1366, height: 900 });
  const accountReferenceField = page.locator('input[name="accountReference"]');
  await expect(accountReferenceField).toHaveValue("bank");
  await paymentModeGroup.getByRole("radio", { name: "Cash" }).check();
  await expect(accountReferenceField).toHaveValue("cash");
  await paymentModeGroup.getByRole("radio", { name: "UPI" }).check();
  await expect(accountReferenceField).toHaveValue("bank");
  await expect(page.getByText("Cash or bank account")).toHaveCount(0);
  await expect(page.getByLabel("Tanker supplier")).toBeVisible();
  await expenseDateField.fill(todayInApartmentTimezone);
  const ratePerTanker = page.getByLabel("Rate per tanker (₹)");
  await expect(ratePerTanker).not.toHaveAttribute("readonly");
  await expect(ratePerTanker).not.toHaveAttribute("required");
  const totalAmount = page.getByLabel("Total Amount (₹)");
  await expect(totalAmount).not.toHaveAttribute("readonly");
  await totalAmount.fill("1000");
  await expect(totalAmount).toHaveValue("1000");
  await ratePerTanker.fill("4500");
  await expect(totalAmount).toHaveValue("4500");
  await page.getByLabel("Number of tankers").fill("2");
  await expect(ratePerTanker).toHaveValue("4500");
  await expect(totalAmount).toHaveValue("9000");
  await page.getByLabel("Tanker supplier").fill("Test Water Supplier");
  await page.getByLabel("Quantity (litres)").fill("10000");
  await expect(page.getByLabel("Expense description")).toHaveCount(0);
  await expect(page.getByLabel("Transaction / Reference No.")).toHaveCount(0);
  await expect(page.getByLabel("Payment proof")).toHaveCount(0);
  await expect(page.getByLabel("Bill / Invoice number")).toHaveCount(0);
  await page.getByLabel("Upload Bill / Invoice").setInputFiles({
    name: "water-bill.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 test bill"),
  });
  await expect(page.getByRole("button", { name: "Save Expense" })).toBeVisible();
  await expect(page.getByRole("button", { name: /approval/i })).toHaveCount(0);
  await page.getByRole("button", { name: "Save Expense" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Expense saved to records." })).toBeVisible();
  expect(submissions).toHaveLength(1);
  expect(submissions[0]).toContain("Test Water Supplier");
  expect(submissions[0]).toMatch(/name="paymentMode"\s+upi/);
  expect(submissions[0]).toMatch(/name="accountReference"\s+bank/);
  expect(submissions[0]).not.toContain("approvalStatus");
  await expect(page.getByRole("heading", { name: "Expense Register" })).toBeVisible();
  await expect(page.getByText("Monthly water delivery")).toBeVisible();
  await page.getByRole("button", { name: "Water Tankers", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Water Tanker Deliveries", exact: true })).toBeVisible();
  const tankerTable = page.getByRole("table");
  await expect(tankerTable.getByRole("cell", { name: "Test Water Supplier" })).toBeVisible();
  await expect(tankerTable.getByRole("cell", { name: "10,000 L" })).toBeVisible();
  await expect(tankerTable.getByRole("cell", { name: "₹4,500" })).toBeVisible();
  await expect(tankerTable.getByRole("cell", { name: "₹9,000" })).toBeVisible();
  await page.getByRole("button", { name: "Expenses & Bills", exact: true }).click();
  await expect(page.getByText("Monthly water delivery")).toBeVisible();
  await page.getByRole("button", { name: "Add Expense" }).click();
  await expect(page.getByLabel("Expense date")).toHaveValue(todayInApartmentTimezone);
  await page.getByLabel("Expense category").selectOption("Staff Salary");
  await expect(page.getByLabel("Tanker supplier")).toHaveCount(0);
  const staffMemberField = page.getByLabel("Staff member / recipient");
  await expect(staffMemberField).toBeVisible();
  await expect(staffMemberField.locator("..").locator("svg")).toBeVisible();
  const salaryMonthField = page.getByLabel("Salary month");
  await expect(salaryMonthField).toHaveValue(todayInApartmentTimezone.slice(0, 7));
  await expect(salaryMonthField.locator("..").locator("svg")).toBeVisible();
});

test("saved expenses can be edited and deleted from the register", async ({ page }) => {
  let deleted = false;
  let edited = false;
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
            description: edited ? "Updated repair entry" : "Repair entry",
            billAvailable: false,
            billNumber: null,
            canEdit: true,
            canDelete: true,
          }],
        },
      });
      return;
    }
    if (route.request().method() === "PATCH") {
      edited = true;
      await route.fulfill({ status: 200, json: { updated: true } });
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
  await page.getByRole("button", { name: "Expenses & Bills", exact: true }).click();
  await page.getByRole("button", { name: "Edit expense Repairs" }).click();
  const editForm = page.locator('form[aria-labelledby="expense-edit-title"]');
  await editForm.getByLabel("Expense description").fill("Updated repair entry");
  await editForm.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Expense updated." })).toBeVisible();
  await expect(page.getByText("Updated repair entry")).toBeVisible();
  const deleteButton = page.getByRole("button", { name: "Delete expense Repairs" });
  await expect(deleteButton).toBeVisible();
  await deleteButton.click();
  const confirmation = page.getByRole("alertdialog", { name: "Delete expense?" });
  await confirmation.getByRole("button", { name: "Delete expense" }).click();
  await expect(page.getByText("No expense records have been saved for this month.")).toBeVisible();
});

test("expense save errors prompt for admin sign-in instead of silently doing nothing", async ({ page }) => {
  await page.route("**/api/admin/expenses", route => route.fulfill({
    status: 401,
    json: { error: { code: "sign_in_required", message: "Sign in with an authorized apartment account to save expenses." } },
  }));
  await mockMaintenanceApi(page);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Expenses & Bills", exact: true }).click();
  await page.getByRole("button", { name: "Add Expense" }).click();
  await page.getByLabel("Expense date").fill("2026-12-10");
  await page.getByLabel("Rate per tanker (₹)").fill("4500");
  await page.getByLabel("Number of tankers").fill("2");
  await page.getByLabel("Tanker supplier").fill("Test Water Supplier");
  await page.getByLabel("Quantity (litres)").fill("10000");
  await page.getByLabel("Upload Bill / Invoice").setInputFiles({
    name: "water-bill.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 test bill"),
  });
  await page.getByRole("button", { name: "Save Expense" }).click();
  await expect(page.getByRole("heading", { name: "Admin sign in required" })).toBeVisible();
  await expect(page.getByLabel("Email address")).toBeVisible();
  await expect(page.getByLabel("Total Amount (₹)")).toHaveValue("9000");
});

test("maintenance register shows all flats and queries the selected month", async ({ page }) => {
  const api = await mockMaintenanceApi(page);
  await page.goto("/admin");
  await page.getByLabel("Reporting year", { exact: true }).selectOption("2026");
  await page.getByLabel("Reporting month", { exact: true }).selectOption("12");
  await expect(page.getByRole("button", { name: /Flat 501: Fully paid/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Flat 502: Partial/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Flat 503: Unpaid/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Flat 504: Not Billed/ })).toBeVisible();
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

  await page.getByRole("button", { name: /Flat 101:.*Submitted/ }).click();
  const paymentDialog = page.getByRole("dialog");
  await paymentDialog.getByRole("button", { name: "View payment history" }).click();
  await expect(paymentDialog.getByRole("button", { name: "Delete pending payment" })).toBeVisible();
  await paymentDialog.getByRole("button", { name: "Delete pending payment" }).click();
  await expect(paymentDialog.getByText("No payments recorded for this month.")).toBeVisible();
  await paymentDialog.getByRole("button", { name: "Close" }).click();

  const unpaidBillDelete = page.getByRole("button", { name: "Delete unpaid bill for flat 503" });
  await expect(unpaidBillDelete).toBeVisible();
  await unpaidBillDelete.click();
  await expect(page.getByRole("button", { name: /Flat 503: Not billed/ })).toBeVisible();

  await page.getByRole("button", { name: /Clear submitted payments and unpaid bills/ }).click();
  const cleanupDialog = page.getByRole("alertdialog", { name: "Clear submitted maintenance data?" });
  await cleanupDialog.getByLabel("Type CLEAR SUBMITTED MAINTENANCE to confirm.").fill("CLEAR SUBMITTED MAINTENANCE");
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
  await expect(dialog.getByRole("status").filter({ hasText: "Payment recorded." })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: /^101/ }).getByRole("img", { name: "Received" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "View payment history" })).toBeVisible();
  await dialog.getByRole("button", { name: "View payment history" }).click();
  await expect(dialog.getByRole("table").getByRole("row").nth(1)).toContainText("Received");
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

test("legacy pending maintenance submissions have no approval action", async ({ page }) => {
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
  await page.getByRole("button", { name: /Flat 101:.*Submitted/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "View payment history" }).click();
  await expect(dialog.getByRole("table").getByRole("row").nth(1)).toContainText("Submitted");
  await expect(dialog.getByRole("button", { name: /Verify payment|Approve payment/i })).toHaveCount(0);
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
  await page.getByRole("button", { name: "Generate Monthly Bills" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Monthly bills generated: 1." })).toBeVisible();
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
  await page.getByLabel("Reporting year", { exact: true }).selectOption("2026");
  await page.getByLabel("Reporting month", { exact: true }).selectOption("12");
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

test("profile controls open actionable menus without approval actions", async ({ page }) => {
  await mockMaintenanceApi(page);
  await page.goto("/admin");
  await expect(page.getByRole("button", { name: /approval|verify payment/i })).toHaveCount(0);

  await page.getByRole("button", { name: "Admin account", exact: true }).click();
  const profileMenu = page.getByRole("menu", { name: "Admin account" });
  await expect(profileMenu.getByRole("menuitem", { name: "Settings" })).toBeVisible();
  await expect(profileMenu.getByRole("menuitem", { name: "Sign out" })).toBeEnabled();
  await profileMenu.getByRole("menuitem", { name: "Settings" }).click();
  await expect(page.getByRole("region", { name: "Settings" })).toBeVisible();
});

test("staff and AMC tabs show empty records and leave entry values blank", async ({ page }) => {
  await mockMaintenanceApi(page);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Expenses & Bills", exact: true }).click();
  await page.getByRole("tab", { name: "Staff Payments" }).click();
  await page.getByRole("button", { name: "Record staff payment" }).click();
  await expect(page.getByRole("heading", { name: "Staff Details" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Payment Details" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bill / Acknowledgement" })).toBeVisible();
  await page.getByLabel("Payment type").selectOption("Dasara Mamulu");
  await expect(page.getByLabel("Amount (₹)")).toHaveValue("");
  await expect(page.getByLabel("Applicable festival")).toHaveValue("");
  await expect(page.getByLabel("Payment date")).toHaveValue("");
  await expect(page.getByRole("cell", { name: "No staff payment records have been saved.", exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "AMC & Services" }).click();
  await page.getByRole("button", { name: "Add AMC Payment" }).click();
  await expect(page.getByRole("heading", { name: "Contract Details" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Payment Details" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bill / Invoice" })).toBeVisible();
  await expect(page.getByLabel("Link contract")).toHaveValue("");
  await expect(page.getByLabel("Amount paid (₹)")).toHaveValue("");
  await expect(page.getByLabel("Payment date")).toHaveValue("");
  await expect(page.getByText("No service contracts have been saved.", { exact: true })).toBeVisible();
});

for (const { action, tab, entryButton, formHeading } of [
  { action: "Pay Watchman", tab: "Staff Payments", entryButton: "Record staff payment", formHeading: "Staff Details" },
  { action: "AMC Payment", tab: "AMC & Services", entryButton: "Add AMC Payment", formHeading: "Contract Details" },
]) {
  test(`mobile dashboard ${action} action opens the ${tab} tab`, async ({ page }) => {
    await mockMaintenanceApi(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin");
    await page.getByRole("button", { name: action, exact: true }).click();
    await expect(page.getByRole("tab", { name: tab })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("button", { name: entryButton, exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: formHeading, exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test("document register starts empty and mobile layout fits the viewport", async ({ page }) => {
  await mockMaintenanceApi(page);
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
