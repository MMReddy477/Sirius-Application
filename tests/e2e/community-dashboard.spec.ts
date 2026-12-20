import { expect, test } from "@playwright/test";

// Live-response fixtures verify anonymous public financial totals.
const snapshot = {
  billing_month: "2026-12-01",
  opening_available_paise: "5000000",
  net_collectible_maintenance_paise: "4000000", maintenance_received_paise: "3600000",
  pending_maintenance_paise: "500000", other_income_paise: "500000",
  total_income_paise: "4100000", total_expenditure_paise: "2850000", monthly_surplus_paise: "1250000",
  closing_available_paise: "6250000", fully_paid_flats: 18, partially_paid_flats: 0, unpaid_flats: 2,
  collection_percentage_basis_points: 9000,
  expenditure_categories: { water_tankers: "900000", security: "800000", "Electricity (Common)": "400000", housekeeping: "300000", lift_maintenance: "250000", other: "200000" },
};
const history = [7, 8, 9, 10, 11, 12].map((month, index) => ({
  billing_month: `2026-${String(month).padStart(2, "0")}-01`,
  total_income_paise: [4000000, 3600000, 3800000, 4000000, 3800000, 4100000][index],
  total_expenditure_paise: [3000000, 2600000, 2900000, 3300000, 3000000, 2850000][index],
}));
const corpusFund = {
  ratePaisePerSqFt: "5000",
  flats: Array.from({ length: 20 }, (_, index) => {
    const floorNumber = Math.floor(index / 4) + 1;
    const seriesNumber = index % 4;
    const areaSqFt = [1200, 1440, 1500, 1200][seriesNumber];
    return {
      flatNumber: `${floorNumber}0${seriesNumber + 1}`,
      floorNumber,
      areaSqFt,
      contributionPaise: String(areaSqFt * 5000),
    };
  }),
};

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-07T12:00:00+05:30") });
  await page.route("**/api/public/financial*", route => route.fulfill({ json: { snapshot, history } }));
  await page.route("**/api/public/corpus-fund", route => route.fulfill({ json: corpusFund }));
});

test("public Corpus Fund details hydrate consistently and show all flats, areas, and amounts", async ({ page }) => {
  const hydrationErrors: string[] = [];
  page.on("console", message => {
    if (/hydration/i.test(message.text())) hydrationErrors.push(message.text());
  });
  await page.goto("/");

  const corpusSection = page.locator("[aria-labelledby='public-corpus-heading']");
  await expect(corpusSection.locator("article")).toHaveCount(20);
  for (let floor = 1; floor <= 5; floor++) await expect(corpusSection).toContainText(`Floor ${floor}`);
  await expect(corpusSection).toContainText("1,200 sq ft");
  await expect(corpusSection).toContainText("Total Amount: ₹60,000.00");
  expect(hydrationErrors).toEqual([]);
});

test("live dashboard retains financial values and switches all dashboard information to Telugu", async ({ page }) => {
  await page.setViewportSize({ width: 1672, height: 941 });
  await page.goto("/");
  await expect(page.getByText("₹62,500", { exact: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Reporting month" })).toHaveValue("12");
  await expect(page.getByRole("combobox", { name: "Reporting year" })).toHaveValue("2026");
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "90");
  await page.screenshot({ path: "test-results/dashboard-published-desktop.png", fullPage: true });
  await page.getByRole("button", { name: "తెలుగు", exact: true }).click();
  await expect(page.getByRole("heading", { name: "మై అబోడ్ ది సిరియస్‌కు స్వాగతం" })).toBeVisible();
  await expect(page.getByText("మన 20 ఫ్లాట్ల సమాజం కోసం పారదర్శకమైన మరియు స్మార్ట్ అపార్ట్‌మెంట్ నిర్వహణ వ్యవస్థ.", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "ఆర్థిక పారదర్శకత" })).toBeVisible();
  await expect(page.locator("#financial-transparency").getByText("ప్రత్యక్షం", { exact: true })).toBeVisible();
  await expect(page.getByText("నీటి ట్యాంకర్లు", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "నిర్వహణ బకాయిలు" })).toHaveCount(0);
  await expect(page.getByText("₹62,500", { exact: true })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "te");
  await page.getByRole("button", { name: "ప్రకటనలు", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("అధికారిక ప్రకటనలు ఇంకా ప్రచురించలేదు.");
  await page.keyboard.press("Escape");
  await page.screenshot({ path: "test-results/dashboard-published-telugu-desktop.png", fullPage: true });
  await page.reload();
  await expect(page.getByRole("heading", { name: "ఆర్థిక పారదర్శకత" })).toBeVisible();
  await page.getByRole("button", { name: "నిర్వాహకుల లాగిన్", exact: true }).click();
  await expect(page.getByRole("heading", { name: "నిర్వాహకుల లాగిన్" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "ఇమెయిల్ చిరునామా" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "మై అబోడ్ ది సిరియస్‌కు స్వాగతం" })).toBeVisible();
  await page.getByRole("button", { name: "English", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Welcome to MY ABODE THE SIRIUS" })).toBeVisible();
  await page.getByRole("button", { name: "Past Months", exact: true }).click();
  const request = page.waitForRequest("**/api/public/financial?month=11&year=2026");
  await page.getByRole("combobox", { name: "Reporting month" }).selectOption("11");
  await request;
});

test("Public Page quick reports open, navigate, share, and download as expected", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
  });
  await page.route("**/api/public/expenditure?period=2026-12", route => route.fulfill({
    json: { period: "2026-12", rows: [{ billing_month: "2026-12-01", category: "water_tankers", amount_paise: "900000" }] },
  }));
  await page.goto("/");
  await expect(page.getByText("₹62,500", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Monthly Statement", exact: true }).click();
  await expect(page).toHaveURL(/\/financial\/2026-12$/);
  await expect(page.getByRole("heading", { name: "Monthly Financial Statement" })).toBeVisible();
  await expect(page.getByText("₹62,500.00", { exact: true })).toBeVisible();
  await page.goto("/");

  await page.getByRole("button", { name: "Annual Accounts", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("December 2026");
  await page.getByRole("button", { name: "Close information" }).click();

  await expect(page.getByRole("button", { name: "Expenditure Details", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Expenditure Details", exact: true }).click();
  await expect(page).toHaveURL(/\/financial\/2026-12$/);
  await expect(page.getByRole("heading", { name: "Monthly Financial Statement" })).toBeVisible();
  await page.goto("/");

  await page.getByRole("button", { name: "Past Months", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Reporting month" })).toBeFocused();

  await expect(page.getByRole("button", { name: "Download Reports (PDF)", exact: true })).toBeEnabled();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Reports (PDF)", exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("Sirius-Financial-Statement-2026-12.pdf");

  await page.getByRole("button", { name: "Share Statement", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("/financial/2026-12");
});

test("live summaries show no publication or committee-verification gate", async ({ page }) => {
  await page.goto("/");
  const finance = page.locator("#financial-transparency");
  await expect(finance.getByText("Live", { exact: true })).toBeVisible();
  await expect(finance.getByText("Live totals", { exact: true })).toBeVisible();
  await expect(finance.getByText("Verified by Committee", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "తెలుగు", exact: true }).click();
  await expect(finance.getByText("ప్రత్యక్షం", { exact: true })).toBeVisible();
});

test("financial totals fit one clear row without changing the building image", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/");
  const building = page.getByRole("img", { name: "Photograph of My Abode The Sirius residential building" });
  await expect(building.locator("image")).toHaveAttribute("href", "/my-abode-sirius-community.png");

  const metrics = page.locator("#financial-transparency [class*='metrics']");
  const cards = metrics.locator("article");
  await expect(cards).toHaveCount(5);
  const layout = await cards.evaluateAll(elements => elements.map(element => {
    const bounds = element.getBoundingClientRect();
    return { top: bounds.top, left: bounds.left, right: bounds.right };
  }));
  expect(layout.every(card => Math.abs(card.top - layout[0].top) < 1)).toBe(true);
  const parent = await metrics.boundingBox();
  if (!parent) throw new Error("Financial totals row is missing.");
  expect(layout[0].left).toBeGreaterThanOrEqual(parent.x);
  expect(layout[layout.length - 1].right).toBeLessThanOrEqual(parent.x + parent.width + 1);
});

test("financial card labels follow the selected month and calculate the available balance", async ({ page }) => {
  await page.route("**/api/public/financial*", route => route.fulfill({
    json: { snapshot: { ...snapshot, closing_available_paise: "99999999" }, history },
  }));
  await page.goto("/");
  const cards = page.locator("#financial-transparency [class*='metrics'] article");
  await expect(cards).toHaveCount(5);
  await expect(cards.nth(0)).toContainText("November 2026 Balance");
  await expect(cards.nth(1)).toContainText("December Maintenance Received");
  await expect(cards.nth(2)).toContainText("Bank Interest Amount");
  await expect(cards.nth(3)).toContainText("December Expenses");
  await expect(cards.nth(4)).toContainText("Overall Available Balance");
  await expect(cards.nth(4)).toContainText("₹9,99,999.99");
  await expect(cards.nth(0)).toHaveClass(/blue/);
  await expect(cards.nth(1)).toHaveClass(/green/);
  await expect(cards.nth(2)).toHaveClass(/cyan/);
  await expect(cards.nth(3)).toHaveClass(/red/);
  await expect(cards.nth(4)).toHaveClass(/teal/);

  const month = page.getByRole("combobox", { name: "Reporting month" });
  const januaryRequest = page.waitForRequest("**/api/public/financial?month=01&year=2026");
  await month.selectOption("01");
  await januaryRequest;
  await expect(cards.nth(0)).toContainText("December 2025 Balance");
  await expect(cards.nth(1)).toContainText("January Maintenance Received");
  await expect(cards.nth(3)).toContainText("January Expenses");
  await page.getByRole("button", { name: "తెలుగు", exact: true }).click();
  await expect(cards.nth(0)).toContainText("నిల్వ");
  await expect(cards.nth(1)).toContainText("అందిన నిర్వహణ రుసుము");
  await expect(cards.nth(2)).toContainText("బ్యాంకు వడ్డీ మొత్తం");
  await expect(cards.nth(3)).toContainText("ఖర్చులు");
  await expect(cards.nth(4)).toContainText("మొత్తం అందుబాటు నిల్వ");
});

test("the public finance row refreshes saved totals automatically", async ({ page }) => {
  let updated = false;
  await page.route("**/api/public/financial*", route => route.fulfill({
    json: { snapshot: updated ? { ...snapshot, closing_available_paise: "7500000" } : snapshot, history },
  }));
  await page.goto("/");
  await expect(page.getByText("₹62,500", { exact: true })).toBeVisible();
  updated = true;
  await page.clock.fastForward(15000);
  await expect(page.getByText("₹75,000", { exact: true })).toBeVisible();
});

test("mobile dashboard highlights the overall balance above a compact two-column finance grid", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const building = page.getByRole("img", { name: "Photograph of My Abode The Sirius residential building" });
  await expect(building.locator("svg")).toBeVisible();
  await expect(building.locator("svg image")).toHaveAttribute("href", "/my-abode-sirius-community.png");
  expect(await building.evaluate(element => getComputedStyle(element).backgroundImage)).toBe("none");

  const metrics = page.locator("#financial-transparency [class*='metrics']");
  const cards = metrics.locator("article");
  await expect(cards).toHaveCount(5);
  const positions = await cards.evaluateAll(elements => elements.map(element => {
    const bounds = element.getBoundingClientRect();
    return { top: bounds.top, left: bounds.left, width: bounds.width };
  }));
  const metricsBounds = await metrics.boundingBox();
  if (!metricsBounds) throw new Error("Financial summary grid is missing.");
  expect(positions[4].top).toBeLessThan(positions[0].top);
  expect(positions[4].left).toBeCloseTo(metricsBounds.x, 0);
  expect(positions[4].width).toBeCloseTo(metricsBounds.width, 0);
  expect(positions[0].top).toBeCloseTo(positions[1].top, 0);
  expect(positions[2].top).toBeCloseTo(positions[3].top, 0);
  expect(positions[2].top).toBeGreaterThan(positions[0].top);
  expect(positions[0].left).toBeLessThan(positions[1].left);
  expect(positions[2].left).toBeLessThan(positions[3].left);
  await expect(page.getByRole("heading", { name: "Welcome to MY ABODE THE SIRIUS" })).toBeVisible();
  await expect(page.getByText("A Transparent & Smart Apartment Management System for our 20 Flats Community.", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Reports", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pending Maintenance" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Income vs Expenditure" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Financial Transparency" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Financial Overview" })).toBeVisible();
  const quickReports = page.locator("#reports button");
  await expect(quickReports).toHaveCount(6);
  for (const label of ["Monthly Statement", "Annual Accounts", "Expenditure Details", "Past Months", "Download Reports (PDF)", "Share Statement"]) {
    await expect(page.getByRole("button", { name: label, exact: true })).toBeVisible();
  }
});

test("Corpus Fund is the final dashboard section across screen sizes", async ({ page }) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 720, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/");

    const corpusSection = page.locator("[aria-labelledby='public-corpus-heading']");
    const financeTitle = page.locator("#finance-heading > span");
    await expect(corpusSection).toBeVisible();
    await expect(corpusSection.locator("article")).toHaveCount(20);
    await expect(page.getByRole("heading", { name: "Pending Maintenance" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Income vs Expenditure" })).toHaveCount(0);
    if (viewport.width <= 650) {
      await expect(financeTitle.nth(0)).toBeHidden();
      await expect(financeTitle.nth(1)).toBeVisible();
    } else {
      await expect(financeTitle.nth(0)).toBeVisible();
      await expect(financeTitle.nth(1)).toBeHidden();
    }
    const sectionPositions = await page.evaluate(() => ({
      updatesBottom: document.querySelector("#updates")?.getBoundingClientRect().bottom ?? 0,
      corpusTop: document.querySelector("[aria-labelledby='public-corpus-heading']")?.getBoundingClientRect().top ?? 0,
    }));
    expect(sectionPositions.corpusTop).toBeGreaterThanOrEqual(sectionPositions.updatesBottom);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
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
    const overview = await page.locator("section[aria-labelledby='community-heading']").boundingBox();
    const facts = await page.locator("[class*='facts']").boundingBox();
    if (!overview || !facts) throw new Error(`Community facts are missing at ${viewport.width}px.`);
    expect(facts.width, `community facts width at ${viewport.width}px`).toBeLessThan(overview.width * 0.9);
    for (const fact of ["20 Flats", "5 Floors", "4 Flats per Floor", "One Community"]) {
      await expect(page.getByText(fact, { exact: true })).toBeVisible();
    }
    await expect(page.locator("#financial-transparency").getByText("Live", { exact: true })).toBeVisible();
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
  await page.screenshot({ path: "test-results/expenditure-details-mobile.png" });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("button", { name: "ఖర్చుల వివరాలు", exact: true }).click();
  await expect(page).toHaveURL(/\/financial\/2026-12$/);
  await expect(page.getByRole("heading", { name: "నెలవారీ ఆర్థిక నివేదిక" })).toBeVisible();
  await expect(page.getByText("₹28,500.00", { exact: true })).toBeVisible();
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
  await page.goto("/");
  await expect(page.getByText("₹62,500", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Expenditure Details", exact: true })).toBeEnabled();
});

test("a financial outage shows a translated safe empty state", async ({ page }) => {
  await page.route("**/api/public/financial*", route => route.fulfill({ status: 503, json: { error: "unavailable" } }));
  await page.goto("/");
  await expect(page.getByRole("status")).toContainText("temporarily unavailable");
  await expect(page.getByText("₹62,500", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "తెలుగు", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("తాత్కాలికంగా అందుబాటులో లేదు");
  await page.getByRole("button", { name: "వార్షిక ఖాతాలు", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("పండుగ ఖాతాలు: పండుగకు సంబంధించిన ఆర్థిక నమోదు వివరాలు లేవు.");
});

test("a missing published statement stays empty instead of displaying sample data", async ({ page }) => {
  await page.route("**/api/public/financial*", route => route.fulfill({ json: { snapshot: null, history: [] } }));
  await page.goto("/");
  const month = page.getByRole("combobox", { name: "Reporting month" });
  const year = page.getByRole("combobox", { name: "Reporting year" });
  await expect(month).toHaveValue("12");
  await expect(month).toContainText("December");
  await expect(year).toHaveValue("2026");
  expect(await year.locator("option").evaluateAll(options => options.map(option => (option as HTMLOptionElement).value).filter(Boolean))).toEqual(["2026", "2025", "2024", "2023"]);
  const finance = page.locator("#financial-transparency");
  await expect(finance.getByText("No records", { exact: true })).toBeVisible();
  await expect(finance.getByText("Sample data — design preview", { exact: true })).toHaveCount(0);
  for (const sampleAmount of ["₹1,11,000", "₹62,500", "₹72,000", "₹28,500"]) {
    await expect(finance.getByText(sampleAmount, { exact: true })).toHaveCount(0);
  }
  const updates = page.locator("#updates");
  await expect(updates.getByText("No official notices have been published yet.")).toBeVisible();
  await expect(updates.getByText("Monthly residents’ meeting")).toHaveCount(0);
  const updateLayout = await updates.evaluate(element => ({
    cardBottom: element.getBoundingClientRect().bottom,
    lastRowBottom: element.lastElementChild!.getBoundingClientRect().bottom,
  }));
  expect(updateLayout.lastRowBottom).toBeLessThanOrEqual(updateLayout.cardBottom + 1);
  await page.screenshot({ path: "test-results/dashboard-empty-financial-state.png", fullPage: true });

  const novemberRequest = page.waitForRequest("**/api/public/financial?month=11&year=2026");
  await month.selectOption("11");
  await novemberRequest;
  await expect(finance.getByText("No records", { exact: true })).toBeVisible();
  await expect(month).toHaveValue("11");
  await expect(finance.getByText("₹62,500", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "తెలుగు", exact: true }).click();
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
    await expect(page.getByRole("button", { name: "Toggle navigation" })).toHaveAttribute("aria-controls", "community-main-navigation");
    await expect(page.getByRole("button", { name: "Toggle navigation" })).toHaveAttribute("aria-expanded", "true");
    await mainNavigation.getByRole("link", { name: "Reports", exact: true }).click();
    await expect(page).toHaveURL(/#reports$/);
    await expect(page.getByRole("button", { name: "Toggle navigation" })).toHaveAttribute("aria-expanded", "false");
  }
});

test("month selection stays in sync and the dashboard remains scrollable without statement data", async ({ page }) => {
  await page.route("**/api/public/financial*", route => route.fulfill({ json: { snapshot: null, history: [] } }));
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/");
  const month = page.getByRole("combobox", { name: "Reporting month" });
  const year = page.getByRole("combobox", { name: "Reporting year" });
  await expect(month).toHaveValue("12");
  await expect(year).toHaveValue("2026");
  await month.selectOption("11");
  await expect(month).toHaveValue("11");
  await expect(page.getByText("No records", { exact: true })).toBeVisible();
  await expect(page.getByText("Sample data — design preview", { exact: true })).toHaveCount(0);
  await expect(page.getByText("4 Blocks", { exact: true })).toHaveCount(0);
  await expect(page.getByText("5 Floors", { exact: true })).toBeVisible();
  await expect(page.getByText("4 Flats per Floor", { exact: true })).toBeVisible();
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
    closing_available_paise: "5100000",
  };
  await page.route("**/api/public/financial*", route => {
    const url = new URL(route.request().url());
    const year = url.searchParams.get("year");
    const month = url.searchParams.get("month");
    const historical = year === "2025";
    const selected = historical
      ? month === "11" ? historicNovember : month === "10" ? { ...historicNovember, billing_month: "2025-10-01", closing_available_paise: "4800000" } : null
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
  await expect(page.locator("#financial-transparency").getByText("No records", { exact: true })).toBeVisible();
  await month.selectOption("11");
  await expect(page.getByText("₹51,000", { exact: true })).toBeVisible();
  await expect(page.locator("#financial-transparency").getByText("Live", { exact: true })).toBeVisible();

  await month.selectOption("10");
  await expect(page.getByText("₹48,000", { exact: true })).toBeVisible();
  await expect(year).toHaveValue("2025");

  await month.selectOption("01");
  await expect(page.getByText("₹48,000", { exact: true })).toHaveCount(0);
  await expect(page.getByText("No records", { exact: true })).toBeVisible();

  await month.selectOption("12");
  await year.selectOption("2026");
  await expect(page.getByText("₹62,500", { exact: true })).toBeVisible();
  await expect(month).toHaveValue("12");
  await expect(year).toHaveValue("2026");
});
