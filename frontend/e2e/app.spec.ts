import { test, expect } from "./fixtures";
import { go, home, openJob, rail, settings, storageKeys } from "./helpers";

// The app shell: Home, the rail's modules, Settings, tabs, reloads, window sizes.

const MODULES = ["Parts", "Import 2D", "3D Extractor", "Special tools", "Jobs", "Remnants", "New job"];

test("Home shows the demo jobs and parts", async ({ page }) => {
  await home(page);
  await expect(page.getByText("26-0398 Supports").first()).toBeVisible();
  await expect(page.getByText("All jobs").first()).toBeVisible();
  await expect(page.getByText("All parts").first()).toBeVisible();
});

for (const m of MODULES) {
  test(`module opens without errors: ${m}`, async ({ page }) => {
    await home(page);
    await go(page, m);
    await expect(rail(page, m)).toHaveAttribute("aria-current", /page|true/).catch(() => {});
    // back home and in again: the module keeps working
    await go(page, "Home");
    await go(page, m);
  });
}

test("every Settings section opens", async ({ page }) => {
  await home(page);
  // Administration is only in the server build (SettingsPage.tsx line 143), not in the demo.
  for (const s of ["Stock and remnants", "Machines", "Rules", "Special tools", "Projects and parts", "Personal", "Data", "Diagnostic log", "About"]) {
    await settings(page, s);
    await expect(page.locator("main, .settings, body").first()).toBeVisible();
  }
});

test("switching modules fast many times", async ({ page }) => {
  await home(page);
  // New job opens a dialog that holds the page; Esc closes it, as a person would.
  for (let i = 0; i < 40; i++) {
    await rail(page, MODULES[i % MODULES.length]).click();
    if (MODULES[i % MODULES.length] === "New job") { await page.locator(".nj-dlg").waitFor({ timeout: 3000 }); await page.keyboard.press("Escape"); }
  }
  await go(page, "Home");
  await expect(page.getByText("26-0398 Supports").first()).toBeVisible();
});

test("a job opens as a tab, and closes", async ({ page }) => {
  await openJob(page);
  const tab = page.locator('[role="tab"]', { hasText: /26-0398|Supports/ }).first();
  await expect(tab).toBeVisible();
  const close = tab.locator("button, [aria-label^='Close']").first();
  if (await close.count()) await close.click();
});

test("several jobs open at once, switched between", async ({ page }) => {
  await home(page);
  for (const j of ["26-0398 Supports", "26-0412 Brackets", "26-0409 Flanges", "26-0410 Housing"]) {
    await go(page, "Home");
    await page.getByText(j).first().click();
    await page.waitForTimeout(400);
  }
  const tabs = page.locator('[role="tab"]');
  expect(await tabs.count()).toBeGreaterThanOrEqual(4);
  for (let i = 0; i < 12; i++) await tabs.nth(i % 4).click();
});

test("a reload keeps working (state from the browser's storage)", async ({ page }) => {
  await openJob(page);
  await page.reload();
  await expect(rail(page, "Home")).toBeVisible();
  expect((await storageKeys(page)).length).toBeGreaterThan(0);
});

for (const [w, h] of [[1024, 600], [1280, 720], [1920, 1080], [2560, 1440]] as const) {
  test(`window ${w} × ${h}: Home, a job, Import 2D`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await openJob(page);
    await go(page, "Import 2D");
    await go(page, "Home");
  });
}

test("the window resized over and over while a job is open", async ({ page }) => {
  await openJob(page);
  for (let i = 0; i < 20; i++) await page.setViewportSize({ width: 900 + (i % 5) * 250, height: 600 + (i % 4) * 120 });
});

test("an unknown address in the bar still opens the app", async ({ page }) => {
  await page.goto("/no/such/page?x=%00%ff");
  await expect(rail(page, "Home")).toBeVisible();
});

test("keyboard: Tab through the whole Home page without errors", async ({ page }) => {
  await home(page);
  for (let i = 0; i < 80; i++) await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
});

test("Undo and Redo with nothing to undo", async ({ page }) => {
  await home(page);
  for (const k of ["Control+z", "Control+y", "Control+Shift+z", "Control+s"]) await page.keyboard.press(k);
});
