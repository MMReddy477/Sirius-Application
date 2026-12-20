import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/admin/maintenance**", route => route.fulfill({
    status: 401, json: { error: { code: "sign_in_required", message: "Sign in required." } },
  }));
});

test("login starts without an error and validates fields before contacting authentication", async ({ page }) => {
  let attempts = 0;
  await page.route("**/auth/v1/token**", route => { attempts += 1; return route.abort(); });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin?reauth=1");
  await expect(page.getByRole("alert")).toHaveCount(0);
  const email = page.getByLabel("Email address", { exact: true });
  const password = page.getByLabel("Password", { exact: true });
  await email.fill("wrong-email");
  await password.fill("preview-password");
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(page.getByTestId("form-errors")).toContainText("Enter a valid email address.");
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(email).toBeFocused();
  await email.fill("admin@example.com");
  await expect(page.getByTestId("form-errors")).toHaveCount(0);
  await password.fill("");
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(page.getByTestId("form-errors")).toContainText("Password: This field is required.");
  await expect(password).toBeFocused();
  await page.getByRole("button", { name: "Switch to Telugu" }).click();
  await expect(page.getByTestId("form-errors")).toContainText("ఈ వివరాన్ని నమోదు చేయాలి.");
  expect(attempts).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/login-validation-mobile.png", fullPage: true });
});

test("login tolerates extension-added control attributes during hydration", async ({ page }) => {
  const hydrationErrors: string[] = [];
  page.on("console", message => {
    if (message.type() === "error" && /hydrat|server rendered|didn't match/i.test(message.text())) hydrationErrors.push(message.text());
  });
  page.on("pageerror", error => hydrationErrors.push(error.message));
  await page.addInitScript(() => {
    // Run like an extension content script: mark controls as the HTML parser
    // adds them, before the app's client scripts attach React handlers.
    const markControls = (node: Node) => {
      if (!(node instanceof Element)) return;
      if (node.matches("input, button")) node.setAttribute("fdprocessedid", "extension-test");
      node.querySelectorAll("input, button").forEach(control => control.setAttribute("fdprocessedid", "extension-test"));
    };
    new MutationObserver(records => {
      records.forEach(record => record.addedNodes.forEach(markControls));
    }).observe(document, { childList: true, subtree: true });
    document.querySelectorAll("input, button").forEach(markControls);
  });
  await page.goto("/admin?preview=1");
  const password = page.getByLabel("Password", { exact: true });
  await expect(password).toBeVisible();
  await expect(password).toHaveAttribute("fdprocessedid", "extension-test");
  await password.fill("Local-preview-only");
  await page.getByRole("button", { name: "Show password", exact: true }).click();
  await expect(password).toHaveAttribute("type", "text");
  expect(await page.locator('input[fdprocessedid="extension-test"], button[fdprocessedid="extension-test"]').count()).toBeGreaterThan(4);
  expect(hydrationErrors).toEqual([]);
});

test("emerald mobile login fits the phone and offers large touch controls", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin?preview=1");
  await page.getByLabel("Email address", { exact: true }).fill("preview@example.com");
  await page.getByLabel("Password", { exact: true }).fill("Local-preview-only");
  const submit = page.getByRole("button", { name: "Sign In", exact: true });
  const bounds = await submit.boundingBox();
  expect(bounds?.width).toBeGreaterThan(250);
  expect(bounds?.height).toBeGreaterThanOrEqual(44);
  expect((await page.getByLabel("Email address", { exact: true }).boundingBox())?.height).toBeGreaterThanOrEqual(47);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true);
  await page.screenshot({ path: "test-results/login-emerald-mobile.png", fullPage: true });
  await page.getByRole("button", { name: "Switch to Telugu" }).click();
  await expect(page.getByRole("dialog")).toHaveAttribute("lang", "te");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/login-emerald-mobile-telugu.png", fullPage: true });
});

test("normal mobile login stays on one screen in English and Telugu", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/admin?reauth=1");
  const dialog = page.getByRole("dialog");
  for (const language of ["en", "te"]) {
    if (language === "te") await page.getByRole("button", { name: "Switch to Telugu" }).click();
    for (const viewport of [
      { width: 320, height: 568 }, { width: 320, height: 640 },
      { width: 360, height: 640 }, { width: 375, height: 667 },
      { width: 360, height: 740 }, { width: 390, height: 844 },
      { width: 430, height: 932 },
    ]) {
      await page.setViewportSize(viewport);
      const layout = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight,
        viewportWidth: innerWidth, viewportHeight: innerHeight,
      }));
      expect(layout.width, `${language} horizontal fit at ${viewport.width}×${viewport.height}`).toBeLessThanOrEqual(layout.viewportWidth);
      expect(layout.height, `${language} vertical fit at ${viewport.width}×${viewport.height}`).toBeLessThanOrEqual(layout.viewportHeight);
      const submit = await dialog.locator('button[type="submit"]').boundingBox();
      expect(submit).not.toBeNull();
      expect(submit!.y + submit!.height).toBeLessThanOrEqual(viewport.height);
      expect(submit!.height).toBeGreaterThanOrEqual(44);
      if (viewport.width === 390 || viewport.height === 568) await page.screenshot({ path: `test-results/login-one-screen-${language}-${viewport.width}.png`, fullPage: true });
    }
  }
  await expect(dialog.getByText("Contact administrator", { exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("list", { name: "Admin features" })).toHaveCount(0);
});

test("combined login and reference designs fit narrow phones and preserve password controls", async ({ page }) => {
  for (const variant of ["combined", "dark", "green", "wave"]) {
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/admin?login=${variant}&reauth=1`);
      if (variant === "combined" || variant === "wave") await expect(page.getByTestId("login-intro")).toBeHidden();
      await expect(page.getByLabel("Email address", { exact: true })).toBeVisible();
      const password = page.getByLabel("Password", { exact: true });
      await password.fill("Local-preview-only");
      await page.getByRole("button", { name: "Show password", exact: true }).click();
      await expect(password).toHaveAttribute("type", "text");
      await page.getByRole("button", { name: "Hide password", exact: true }).click();
      await expect(password).toHaveAttribute("type", "password");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `test-results/login-${variant}-${width}.png`, fullPage: true });
    }
  }
});

test("incorrect credentials drop masked dots, clear the password, and keep admin protected", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/auth/v1/token**", route => route.fulfill({
    status: 400, headers: { "x-supabase-api-version": "2024-01-01" }, json: { code: "invalid_credentials", msg: "Invalid login credentials" },
  }));
  await page.goto("/admin?preview=1");
  await page.getByLabel("Email address", { exact: true }).fill("preview@example.com");
  const password = page.getByLabel("Password", { exact: true });
  await password.fill("Incorrect-preview");
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(page.locator("#login-notice")).toHaveText("Incorrect email or password. Please try again.");
  await expect(password).toHaveValue("");
  await expect(password).toBeFocused();
  await expect(page.getByTestId("password-drops").locator("i")).toHaveCount(17);
  await expect(page.getByRole("heading", { name: "Admin Login" })).toBeVisible();
  await expect(page.getByTestId("password-drops")).toHaveCount(0);
  await password.fill("Corrected-preview");
  await expect(page.locator("#login-notice")).toHaveCount(0);
  await expect(password).not.toHaveAttribute("aria-invalid", "true");
});

test("service errors preserve the password and never trigger wrong-password animation", async ({ page }) => {
  await page.route("**/auth/v1/token**", route => route.fulfill({
    status: 429, json: { code: "over_request_rate_limit", msg: "Please try again later." },
  }));
  await page.goto("/admin?login=dark&reauth=1");
  await page.getByLabel("Email address", { exact: true }).fill("preview@example.com");
  const password = page.getByLabel("Password", { exact: true });
  await password.fill("Local-preview-only");
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(page.locator("#login-notice")).toHaveText("Too many sign-in attempts. Please wait a few minutes and try again.");
  await expect(password).toHaveValue("Local-preview-only");
  await expect(page.getByTestId("password-drops")).toHaveCount(0);
});

test("green button settles for valid fields and keyboard focus", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin?login=green&reauth=1");
  const button = page.getByRole("button", { name: "Sign In", exact: true });
  const initial = await button.boundingBox();
  if (!initial) throw new Error("Sign-in button missing");
  await page.mouse.move(initial.x + initial.width / 2 - 20, initial.y + initial.height / 2);
  await expect.poll(async () => (await button.boundingBox())?.x).not.toBe(initial.x);
  await button.focus();
  await expect.poll(async () => Math.abs(((await button.boundingBox())?.x ?? 0) - initial.x)).toBeLessThan(2);
  await page.getByLabel("Email address", { exact: true }).fill("preview@example.com");
  await page.getByLabel("Password", { exact: true }).fill("Local-preview-only");
  await expect(page.getByTestId("signin-track")).toHaveAttribute("data-ready", "true");
  await expect.poll(async () => Math.abs(((await button.boundingBox())?.x ?? 0) - initial.x)).toBeLessThan(2);
});

test("wave introduction respects reduced motion and social actions stay unavailable", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/admin?login=wave&reauth=1");
  await expect(page.getByRole("heading", { name: "Welcome Back" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Google sign-in unavailable" })).toBeDisabled();
  expect(await page.locator("main").evaluate(element => {
    const splash = element.querySelector(':scope > [aria-hidden="true"]');
    return splash ? getComputedStyle(splash).display : null;
  })).toBe("none");
});

test("comparison page leads with the combined mobile login and keeps the references", async ({ page }) => {
  await page.goto("/login-designs");
  await expect(page.locator("iframe")).toHaveCount(4);
  await expect(page.getByRole("heading", { name: "Combined mobile login", exact: true })).toBeVisible();
  for (const title of ["Password drop", "Catch the button", "Welcome in waves"]) {
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  }
});

test("mobile Admin Login opens over the public page immediately and keeps Back at the top", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/public/financial**", route => route.fulfill({ json: { snapshot: null, history: [] } }));
  await page.route("**/api/public/corpus-fund**", route => route.fulfill({ json: { ratePaisePerSqFt: "0", flats: [] } }));
  await page.goto("/");
  await page.getByRole("button", { name: "Admin Login", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\?reauth=1$/);
  const dialog = page.getByRole("dialog", { name: "Admin Login", exact: true });
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId("login-intro")).toHaveCount(0);
  await expect(page.getByTestId("community-login-backdrop")).toHaveAttribute("inert", "");
  const password = page.getByLabel("Password", { exact: true });
  await password.fill("Local-preview-only");
  await expect(password).toHaveValue("Local-preview-only");
  const back = page.getByRole("link", { name: "Back to public page", exact: true });
  await expect(back).toBeVisible();
  expect((await back.boundingBox())?.y).toBeLessThan(60);
  const last = page.getByRole("button", { name: "Sign In", exact: true });
  await last.focus();
  await page.keyboard.press("Tab");
  await expect(back).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("dialog", { name: "Admin Login", exact: true })).toHaveCount(0);
});

test("unauthenticated admin login does not wait for maintenance data", async ({ page }) => {
  let authorizationChecks = 0;
  let maintenanceDataRequests = 0;
  page.on("request", request => {
    if (!request.url().includes("/api/admin/maintenance")) return;
    if (new URL(request.url()).searchParams.get("authOnly") === "1") authorizationChecks += 1;
    else maintenanceDataRequests += 1;
  });
  await page.goto("/admin");
  await expect(page.getByRole("dialog", { name: "Admin Login", exact: true })).toBeVisible();
  expect(authorizationChecks).toBe(1);
  expect(maintenanceDataRequests).toBe(0);
});

test("forgot password sends a generic reset email on mobile, tablet, and desktop", async ({ page }) => {
  const resetDetails: { email?: string; redirect: string | null } = { redirect: null };
  let resetRequests = 0;
  await page.route("**/auth/v1/recover**", async route => {
    resetRequests += 1;
    resetDetails.email = (route.request().postDataJSON() as { email?: string }).email;
    resetDetails.redirect = new URL(route.request().url()).searchParams.get("redirect_to");
    await route.fulfill({ status: 200, json: {} });
  });
  await page.goto("/admin?reauth=1");
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await expect(page.locator("#login-notice")).toContainText("Enter a valid email address before requesting a reset.");
  expect(resetRequests).toBe(0);

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/admin?reauth=1");
    const resetButton = page.getByRole("button", { name: "Forgot password?" });
    await expect(resetButton).toBeVisible();
    await page.getByLabel("Email address", { exact: true }).fill("admin@example.com");
    await resetButton.click();
    await expect(page.getByRole("status")).toContainText("If an account exists for this email, a password reset link has been sent.");
    expect(resetDetails.email).toBe("admin@example.com");
    expect(resetDetails.redirect).toContain("/admin?recovery=1");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  expect(resetRequests).toBe(3);
});

test("password recovery requires matching new passwords before updating Supabase", async ({ page }) => {
  let updateRequests = 0;
  page.on("request", request => {
    if (request.url().includes("/auth/v1/user") && request.method() === "PUT") updateRequests += 1;
  });
  await page.goto("/admin?recovery=1");
  await expect(page.getByRole("heading", { name: "Set a new password" })).toBeVisible();
  await expect(page.getByLabel("Email address", { exact: true })).toHaveCount(0);
  await page.getByLabel("New password", { exact: true }).fill("NewStrongPassword123!");
  await page.getByLabel("Confirm new password", { exact: true }).fill("DifferentPassword123!");
  await page.getByRole("button", { name: "Update Password" }).click();
  await expect(page.locator("#login-notice")).toContainText("New passwords do not match.");
  expect(updateRequests).toBe(0);
});

test("combined mobile Sign In follows mouse and touch movement until the form is ready", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin?login=combined&reauth=1");
  const submit = page.getByRole("button", { name: "Sign In", exact: true });
  const track = page.getByTestId("signin-track");
  await expect(submit).toBeVisible();
  const initial = await submit.boundingBox();
  const mobileTrack = await track.boundingBox();
  expect(initial).not.toBeNull();
  expect(mobileTrack).not.toBeNull();
  expect(initial!.height).toBeGreaterThanOrEqual(44);
  expect(initial!.width).toBeLessThan(mobileTrack!.width);
  expect(initial!.x + initial!.width / 2).toBeCloseTo(mobileTrack!.x + mobileTrack!.width / 2, 0);

  await page.mouse.move(mobileTrack!.x + 8, mobileTrack!.y + mobileTrack!.height / 2);
  await page.waitForTimeout(300);
  const mouseMoved = await submit.boundingBox();
  expect(mouseMoved).not.toBeNull();
  expect(mouseMoved!.x).toBeGreaterThan(initial!.x + 10);

  const touchSession = await page.context().newCDPSession(page);
  await touchSession.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  const centerX = mobileTrack!.x + mobileTrack!.width / 2;
  const touchY = mobileTrack!.y + mobileTrack!.height / 2;
  await touchSession.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: centerX, y: touchY, id: 1 }],
  });
  await touchSession.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: mobileTrack!.x + 8, y: touchY, id: 1 }],
  });
  await touchSession.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(300);
  const touchMovedRight = await submit.boundingBox();
  expect(touchMovedRight).not.toBeNull();
  expect(touchMovedRight!.x).toBeGreaterThan(initial!.x + 10);

  await touchSession.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: centerX, y: touchY, id: 2 }],
  });
  await touchSession.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: mobileTrack!.x + mobileTrack!.width - 8, y: touchY, id: 2 }],
  });
  await touchSession.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(300);
  const touchMovedLeft = await submit.boundingBox();
  expect(touchMovedLeft).not.toBeNull();
  expect(touchMovedLeft!.x).toBeLessThan(initial!.x - 10);

  await page.getByLabel("Email address", { exact: true }).fill("preview@example.com");
  await page.getByLabel("Password", { exact: true }).fill("Local-preview-only");
  await expect(submit).toBeEnabled();
  await expect(submit).toBeInViewport();
  await expect(track).toHaveAttribute("data-ready", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect.poll(async () => {
    const centeredWhenReady = await submit.boundingBox();
    return centeredWhenReady ? Math.abs(centeredWhenReady.x - initial!.x) : Infinity;
  }).toBeLessThan(2);

  const mobileWidth = initial!.width;
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.waitForTimeout(100);
  const desktop = await submit.boundingBox();
  expect(desktop).not.toBeNull();
  expect(Math.abs(desktop!.width - mobileWidth)).toBeLessThan(2);
});
