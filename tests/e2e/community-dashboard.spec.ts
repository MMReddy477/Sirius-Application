import { expect, test } from "@playwright/test";

// Published-response fixtures also verify that actual records take precedence over the temporary sample preview.
const snapshot = {
  id: "published-test", billing_month: "2026-12-01", financial_year: "2026-27", statement_status: "finalized",
  opening_available_paise: "5000000", reserve_fund_paise: "0", maintenance_per_flat_paise: "200000",
  net_collectible_maintenance_paise: "4000000", maintenance_received_paise: "3600000",
  previous_dues_collected_paise: "0", advance_payments_paise: "0", other_income_paise: "500000",
  total_income_paise: "4100000", total_expenditure_paise: "2850000", monthly_surplus_paise: "1250000",
  closing_available_paise: "6250000", fully_paid_flats: 18, partially_paid_flats: 0, unpaid_flats: 2,
  collection_percentage_basis_points: 9000,
  expenditure_categories: { water_tankers: "900000", security: "800000", "Electricity (Common)": "400000", housekeeping: "300000", lift_maintenance: "250000", other: "200000" },
  published_at: "2027-01-01T05:00:00Z",
};
const history = [7, 8, 9, 10, 11, 12].map((month, index) => ({
  billing_month: `2026-${String(month).padStart(2, "0")}-01`,
  total_income_paise: [4000000, 3600000, 3800000, 4000000, 3800000, 4100000][index],
  total_expenditure_paise: [3000000, 2600000, 2900000, 3300000, 3000000, 2850000][index],
}));

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-07T12:00:00+05:30") });
  await page.route("**/api/public/financial*", route => route.fulfill({ json: { snapshot, history } }));
});

test("published dashboard retains financial values and switches all dashboard information to Telugu", async ({ page }) => {
  await page.setViewportSize({ width: 1672, height: 941 });
  await page.goto("/");
  await expect(page.getByText("₹62,500", { exact: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Reporting month" })).toHaveValue("12");
  await expect(page.getByRole("combobox", { name: "Reporting year" })).toHaveValue("2026");
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "90");
  await page.screenshot({ path: "test-results/dashboard-published-desktop.png", fullPage: true });
  await page.getByRole("button", { name: "తెలుగు", exact: true }).click();
  await expect(page.getByRole("heading", { name: "మన ఇల్లు. మన సమాజం." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "ఆర్థిక పారదర్శకత" })).toBeVisible();
  await expect(page.getByText("ఖరారు చేసిన నివేదిక", { exact: true })).toBeVisible();
  await expect(page.getByText("నీటి ట్యాంకర్లు", { exact: true })).toBeVisible();
  await expect(page.getByText("18 చెల్లించారు")).toBeVisible();
  await expect(page.getByText("2 పెండింగ్")).toBeVisible();
  await expect(page.getByText("₹62,500", { exact: true })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "te");
  await page.getByRole("button", { name: "ప్రకటనలు", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("అధికారిక ప్రకటనలు ఇంకా ప్రచురించలేదు.");
  await page.keyboard.press("Escape");
  await page.screenshot({ path: "test-results/dashboard-published-telugu-desktop.png", fullPage: true });
  await page.reload();
  await expect(page.getByRole("heading", { name: "ఆర్థిక పారదర్శకత" })).toBeVisible();
  await page.getByRole("button", { name: "నివాసుల లాగిన్", exact: true }).click();
  await expect(page.getByRole("heading", { name: "తిరిగి స్వాగతం" })).toBeVisible();
  await expect(page.getByText("ఇమెయిల్ చిరునామా", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "లాగిన్ మూసివేయండి" }).click();
  await page.getByRole("button", { name: "English", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Our Home. Our Community." })).toBeVisible();
  await page.getByRole("button", { name: "Past Months", exact: true }).click();
  const request = page.waitForRequest("**/api/public/financial?month=11&year=2026");
  await page.getByRole("combobox", { name: "Reporting month" }).selectOption("11");
  await request;
});

test("finalized monthly statements show their publication date and committee verification", async ({ page }) => {
  await page.route("**/api/public/financial*", route => {
    const month = new URL(route.request().url()).searchParams.get("month");
    const selected = month === "11"
      ? { ...snapshot, billing_month: "2026-11-01", published_at: "2026-12-03T05:00:00Z" }
      : snapshot;
    return route.fulfill({ json: { snapshot: selected, history } });
  });
  await page.goto("/");
  await page.getByRole("combobox", { name: "Reporting month" }).selectOption("11");
  const finance = page.locator("#financial-transparency");
  await expect(finance.getByText("Finalized Statement", { exact: true })).toBeVisible();
  await expect(finance).toContainText("Published: 03 Dec 2026");
  await expect(finance.getByText("Verified by Committee", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "తెలుగు", exact: true }).click();
  await expect(finance.getByText("ఖరారు చేసిన నివేదిక", { exact: true })).toBeVisible();
  await expect(finance.getByText("కమిటీ ద్వారా ధృవీకరించబడింది", { exact: true })).toBeVisible();
});

test("the building image keeps its natural proportion and preserves all community facts", async ({ page }) => {
  for (const viewport of [{ width: 880, height: 900 }, { width: 1897, height: 900 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/");
    const building = page.getByRole("img", { name: "Photograph of My Abode The Sirius residential building" });
    const bounds = await building.boundingBox();
    if (!bounds) throw new Error(`Building image is missing at ${viewport.width}px.`);
    const ratio = bounds.width / bounds.height;
    expect(ratio, `building image at ${viewport.width}px`).toBeGreaterThan(1.25);
    expect(ratio, `building image at ${viewport.width}px`).toBeLessThan(1.34);
    for (const fact of ["20 Flats", "5 Floors", "4 Flats / Floor", "One Community"]) {
      await expect(page.getByText(fact, { exact: true })).toBeVisible();
    }
    await expect(page.locator("#financial-transparency").getByText("Finalized Statement", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/building-hero-${viewport.width}.png`, fullPage: true });
  }
});

test("English and Telugu dashboards fit phone screens and preserve the language in reports", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByText("₹62,500", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/dashboard-published-mobile.png", fullPage: true });
  await page.getByRole("button", { name: "తెలుగు", exact: true }).click();
  await expect(page.getByRole("heading", { name: "ఆర్థిక సంగ్రహం" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/dashboard-published-telugu-mobile.png", fullPage: true });
  await page.route("**/api/public/expenditure*", route => route.fulfill({ json: {
    snapshot: { statement_status: "finalized" },
    rows: [
      { transaction_date: "2026-12-01", category: "water_tankers", description: "నీటి సరఫరా", amount_paise: "900000" },
      { transaction_date: "2026-12-02", category: "security", description: "నెలవారీ భద్రతా సేవ", amount_paise: "800000" },
    ],
  } }));
  const expenditureRequest = page.waitForRequest("**/api/public/expenditure?period=2026-12");
  await page.getByRole("button", { name: "ఖర్చుల వివరాలు", exact: true }).click();
  await expenditureRequest;
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("heading", { name: "ఖర్చుల వివరాలు", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "నీటి ట్యాంకర్లు" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "నెలవారీ భద్రతా సేవ" })).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("₹17,000");
  await page.screenshot({ path: "test-results/expenditure-details-mobile.png" });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("button", { name: "ఖర్చుల వివరాలు", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("₹17,000");
  await page.screenshot({ path: "test-results/expenditure-details-desktop.png" });
});

test("short desktop windows scroll through the full dashboard instead of clipping it", async ({ page }) => {
  await page.setViewportSize({ width: 1897, height: 403 });
  await page.goto("/");
  const documentHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  expect(documentHeight).toBeGreaterThan(403);
  const footer = page.getByRole("contentinfo");
  await footer.scrollIntoViewIfNeeded();
  await expect(footer).toBeInViewport();
});

test("expenditure dialog distinguishes a failed request from an empty statement", async ({ page }) => {
  await page.route("**/api/public/expenditure*", route => route.fulfill({ status: 503, json: { error: "unavailable" } }));
  await page.goto("/");
  await expect(page.getByText("₹62,500", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Expenditure Details", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Unable to load approved expenditure details. Please try again.");
});

test("a financial outage shows a translated safe empty state", async ({ page }) => {
  await page.route("**/api/public/financial*", route => route.fulfill({ status: 503, json: { error: "unavailable" } }));
  await page.goto("/");
  await expect(page.getByRole("status")).toContainText("temporarily unavailable");
  await expect(page.getByText("₹62,500", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "తెలుగు", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("తాత్కాలికంగా అందుబాటులో లేదు");
  await page.getByRole("button", { name: "వార్షిక ఖాతాలు", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("పండుగ ఖాతాలు: ఆమోదించిన పండుగ ఖాతాలు ఇంకా ప్రచురించలేదు.");
});

test("a missing published statement uses clearly marked current-month sample data", async ({ page }) => {
  await page.route("**/api/public/financial*", route => route.fulfill({ json: { snapshot: null, history: [] } }));
  await page.goto("/");
  const month = page.getByRole("combobox", { name: "Reporting month" });
  const year = page.getByRole("combobox", { name: "Reporting year" });
  await expect(month).toHaveValue("12");
  await expect(month).toContainText("December");
  await expect(year).toHaveValue("2026");
  expect(await year.locator("option").evaluateAll(options => options.map(option => (option as HTMLOptionElement).value).filter(Boolean))).toEqual(["2026", "2025", "2024", "2023"]);
  const finance = page.locator("#financial-transparency");
  await expect(finance.getByText("Sample data — design preview", { exact: true })).toBeVisible();
  await expect(finance.getByText("₹1,11,000", { exact: true })).toBeVisible();
  await expect(finance.getByText("Sample", { exact: true })).toBeVisible();
  const updates = page.locator("#updates");
  await expect(updates.getByText("December 2026 Maintenance")).toBeVisible();
  await expect(updates.getByText("per flat", { exact: true })).toBeVisible();
  await expect(updates.getByText("₹4,000", { exact: true })).toBeVisible();
  const updateLayout = await updates.evaluate(element => ({
    cardBottom: element.getBoundingClientRect().bottom,
    lastRowBottom: element.lastElementChild!.getBoundingClientRect().bottom,
  }));
  expect(updateLayout.lastRowBottom).toBeLessThanOrEqual(updateLayout.cardBottom + 1);
  await page.screenshot({ path: "test-results/dashboard-current-period-preview.png", fullPage: true });

  await month.selectOption("11");
  await expect(page.getByText("Sample data — design preview", { exact: true })).toBeVisible();
  await expect(month).toHaveValue("11");
  await expect(page.getByText("₹62,500", { exact: true })).toBeVisible();
  await expect(page.getByText("Sample date:")).toContainText("03 Dec 2026");
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "90");
  await page.screenshot({ path: "test-results/dashboard-sample-preview.png", fullPage: true });
  await page.getByRole("button", { name: "Expenditure Details", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Sample data is for preview only.");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "తెలుగు", exact: true }).click();
  await expect(page.getByText("నమూనా సమాచారం — డిజైన్ ప్రివ్యూ", { exact: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "నివేదిక నెల" })).toHaveValue("11");
  await expect(page.getByRole("combobox", { name: "నివేదిక సంవత్సరం" })).toHaveValue("2026");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("expanded tablet and mobile navigation sits below the header wave", async ({ page }) => {
  const mainNavigation = page.getByRole("navigation", { name: "Main navigation" });
  for (const width of [720, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await page.getByRole("button", { name: "Toggle navigation" }).click();
    const waveBottom = await page.locator("header > svg").last().evaluate(element => element.getBoundingClientRect().bottom);
    const navigationTop = await mainNavigation.evaluate(element => element.getBoundingClientRect().top);
    expect(navigationTop, `navigation at ${width}px`).toBeGreaterThan(waveBottom);
    await expect(mainNavigation.getByRole("link", { name: "Home", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Toggle navigation" }).click();
  }
});

test("month dropdown changes sample statements and the desktop dashboard remains scrollable", async ({ page }) => {
  await page.route("**/api/public/financial*", route => route.fulfill({ json: { snapshot: null, history: [] } }));
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/");
  const month = page.getByRole("combobox", { name: "Reporting month" });
  await expect(month).toHaveValue("12");
  await month.selectOption("11");
  await expect(page.getByText("₹62,500", { exact: true })).toBeVisible();
  await expect(page.getByText("4 Blocks", { exact: true })).toHaveCount(0);
  await expect(page.getByText("5 Floors", { exact: true })).toBeVisible();
  await expect(page.getByText("4 Flats / Floor", { exact: true })).toBeVisible();
  await month.selectOption("06");
  await expect(page.getByText("₹16,000", { exact: true })).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "87.5");
  await month.selectOption("10");
  await expect(page.getByText("₹42,000", { exact: true })).toBeVisible();
  await month.selectOption("11");
  await expect(page.getByText("₹62,500", { exact: true })).toBeVisible();
  for (const language of ["English", "తెలుగు"]) {
    await page.getByRole("button", { name: language, exact: true }).click();
    for (const viewport of [{ width: 1280, height: 720 }, { width: 1366, height: 768 }, { width: 1440, height: 900 }, { width: 1514, height: 706 }, { width: 1892, height: 882 }, { width: 1920, height: 1080 }]) {
      await page.setViewportSize(viewport);
      const dimensions = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight, viewportWidth: innerWidth, viewportHeight: innerHeight }));
      expect(dimensions.width, `${language} at ${viewport.width}px`).toBeLessThanOrEqual(dimensions.viewportWidth);
      expect(dimensions.height, `${language} at ${viewport.width}×${viewport.height}`).toBeGreaterThanOrEqual(dimensions.viewportHeight);
      const overlaps = await page.locator("main#home > *").evaluateAll(elements => {
        const regions = elements.map(element => ({ name: element.id || element.tagName, bounds: element.getBoundingClientRect() }));
        return regions.flatMap((region, index) => regions.slice(index + 1).flatMap(other => {
          const width = Math.min(region.bounds.right, other.bounds.right) - Math.max(region.bounds.left, other.bounds.left);
          const height = Math.min(region.bounds.bottom, other.bounds.bottom) - Math.max(region.bounds.top, other.bounds.top);
          return width > 1 && height > 1 ? [`${region.name} overlaps ${other.name}`] : [];
        }));
      });
      expect(overlaps, `${language} at ${viewport.width}px`).toEqual([]);
      const footer = page.getByRole("contentinfo");
      await footer.scrollIntoViewIfNeeded();
      await expect(footer).toBeInViewport();
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `test-results/dashboard-one-page-${language === "English" ? "en" : "te"}-${viewport.width}.png`, fullPage: true });
    }
  }
});

test("selecting a published month requests and displays that month's records", async ({ page }) => {
  await page.route("**/api/public/financial*", route => {
    const selected = new URL(route.request().url()).searchParams.get("month");
    return route.fulfill({ json: { snapshot: selected === "11" ? { ...snapshot, billing_month: "2026-11-01", closing_available_paise: "3900000" } : snapshot, history } });
  });
  await page.goto("/");
  await expect(page.getByText("₹62,500", { exact: true })).toBeVisible();
  const month = page.getByRole("combobox", { name: "Reporting month" });
  await expect(month).toHaveValue("12");
  await expect(month.locator('option[value=""]')).toHaveCount(0);
  await expect(month.locator('option[value="12"]')).toHaveText("December");
  await expect(month.locator('option[value="11"]')).toHaveText("November");
  const novemberRequest = page.waitForRequest("**/api/public/financial?month=11&year=2026");
  await month.selectOption("11");
  await novemberRequest;
  await expect(page.getByText("₹39,000", { exact: true })).toBeVisible();
  await expect(page.getByText("Sample data — design preview", { exact: true })).toHaveCount(0);
  const decemberRequest = page.waitForRequest("**/api/public/financial?month=12&year=2026");
  await month.selectOption("12");
  await decemberRequest;
  await expect(page.getByText("₹62,500", { exact: true })).toBeVisible();
});

test("calendar month and year selections keep the statement period in sync", async ({ page }) => {
  const historicNovember = {
    ...snapshot,
    billing_month: "2025-11-01",
    financial_year: "2025-26",
    closing_available_paise: "5100000",
    published_at: "2025-12-03T05:00:00Z",
  };
  await page.route("**/api/public/financial*", route => {
    const url = new URL(route.request().url());
    const year = url.searchParams.get("year");
    const month = url.searchParams.get("month");
    const historical = year === "2025";
    const selected = historical
      ? month === "11" ? historicNovember : month === "10" ? { ...historicNovember, billing_month: "2025-10-01", closing_available_paise: "4800000", published_at: "2025-11-03T05:00:00Z" } : null
      : snapshot;
    const selectedHistory = historical
      ? [{ billing_month: "2025-10-01", total_income_paise: "3800000", total_expenditure_paise: "3000000" }, { billing_month: "2025-11-01", total_income_paise: "4100000", total_expenditure_paise: "2850000" }]
      : history;
    return route.fulfill({ json: { snapshot: selected, history: selectedHistory, availablePeriods: ["2026-12-01", "2026-11-01", "2025-11-01", "2025-10-01"] } });
  });

  await page.goto("/");
  await expect(page.getByText("₹62,500", { exact: true })).toBeVisible();
  const month = page.getByRole("combobox", { name: "Reporting month" });
  const year = page.getByRole("combobox", { name: "Reporting year" });
  await expect(month).toHaveValue("12");
  await expect(year).toHaveValue("2026");
  await expect(month.locator('option[value=""]')).toHaveCount(0);
  await expect(year.locator('option[value=""]')).toHaveCount(0);
  await expect(month.locator('option[value="12"]')).toHaveCount(1);
  await expect(month.locator('option[value="12"]')).toHaveText("December");
  await expect(month.locator('option[value="11"]')).toHaveText("November");
  await expect(year.locator('option[value="2023"]')).toHaveCount(1);

  await year.selectOption("2025");
  await expect(month).toHaveValue("12");
  await expect(page.getByText("₹51,000", { exact: true })).toHaveCount(0);
  await expect(page.locator("#financial-transparency").getByText("Not published", { exact: true })).toBeVisible();
  await month.selectOption("11");
  await expect(page.getByText("₹51,000", { exact: true })).toBeVisible();
  await expect(page.getByText("Published:")).toContainText("03 Dec 2025");

  await month.selectOption("10");
  await expect(page.getByText("₹48,000", { exact: true })).toBeVisible();
  await expect(year).toHaveValue("2025");
  await expect(page.getByText("Published:")).toContainText("03 Nov 2025");

  await month.selectOption("01");
  await expect(page.getByText("₹48,000", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Published: —")).toBeVisible();
  await expect(page.getByText("No approved history is available for this period.")).toBeVisible();

  await month.selectOption("12");
  await year.selectOption("2026");
  await expect(page.getByText("₹62,500", { exact: true })).toBeVisible();
  await expect(month).toHaveValue("12");
  await expect(year).toHaveValue("2026");
});
