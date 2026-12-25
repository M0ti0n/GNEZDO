import { test, expect } from "./fixtures";
import { go, home, openJob, section, toast, waitToast } from "./helpers";

// A job: Work parts, stock, Automatic nest, New job, Save / Save as, the report.

test.describe("the demo job", () => {
  test.beforeEach(async ({ page }) => { await openJob(page); });

  test("every section of the job opens", async ({ page }) => {
    for (const s of [/^work parts/i, /^automatic nest/i, /^manual nest/i, /^process/i, /^report/i]) {
      const b = section(page, s);
      if (await b.count()) { await b.click(); await page.waitForTimeout(300); }
    }
  });

  test("work parts: odd quantities", async ({ page }) => {
    await section(page, /^work parts/i).click();
    const qty = page.locator("input[aria-label*='ty' i], td input[type=number], td input[inputmode=numeric]");
    const n = Math.min(await qty.count(), 4);
    for (let i = 0; i < n; i++) {
      for (const v of ["0", "-3", "100000", "2.5", "abc", "", "1e3", "007"]) {
        await qty.nth(i).fill(v).catch(() => {});
        await page.keyboard.press("Tab");
      }
      await qty.nth(i).fill("3").catch(() => {});
    }
  });

  test("Automatic nest in the demo (no server) says why it cannot run", async ({ page }) => {
    await section(page, /^automatic nest/i).click();
    for (const name of [/^fast/i, /^thorough/i]) {
      const b = page.getByRole("button", { name }).first();
      if (!(await b.count())) continue;
      await b.click();
      await page.waitForTimeout(1500);
      expect(await toast(page)).not.toMatch(/undefined|NaN|\[object/i);
    }
  });

  test("Add sheet: missing material, zero and huge sizes, odd thickness", async ({ page }) => {
    await section(page, /^manual nest/i).click();
    for (const [mat, th, l, w] of [["", "8", "3000", "1500"], ["S235", "0", "3000", "1500"], ["S235", "8", "0", "0"], ["S235", "8", "999999", "999999"], ["S235", "-8", "3000", "1500"], ["S235", "8,5", "3000,5", "1500"], ["ščž", "8", "3000", "1500"]]) {
      await page.getByRole("button", { name: /^add sheet/i }).first().click();
      await page.getByLabel("Material", { exact: true }).fill(mat);
      await page.getByLabel("Thickness in mm", { exact: true }).fill(th);
      // the dialog calls them "Size X (mm)" and "Size Y (mm)"; /length/ found a box behind the dialog and waited forever
      const len = page.getByLabel("Size X (mm)", { exact: true }), wid = page.getByLabel("Size Y (mm)", { exact: true });
      if (await len.count()) await len.fill(l, { timeout: 2000 }).catch(() => {});
      if (await wid.count()) await wid.fill(w, { timeout: 2000 }).catch(() => {});
      await page.locator("button.btn-save", { hasText: /add sheet/i }).click({ timeout: 2000 }).catch(() => {});  // a disabled button waited the whole test
      // Esc from a field: the first undoes a typed change, the next closes the dialog
      const dlg = page.getByRole("dialog", { name: "Add sheet" });
      for (let k = 0; k < 2 && await dlg.count(); k++) await page.keyboard.press("Escape");
      await expect(dlg).toHaveCount(0);
    }
  });

  test("Save, then Save as with the same name and odd names", async ({ page }) => {
    await page.keyboard.press("Control+s");
    await page.waitForTimeout(500);
    for (const name of ["26-0398 Supports", "", "   ", "a".repeat(300), "../../etc/passwd", "CON", "name/with\\slashes:*?", "ščž ŠČŽ"]) {
      const b = page.getByRole("button", { name: /^save as$/i }).first();
      if (!(await b.count())) break;
      await b.click();
      const box = page.locator(".dlg input:visible, [role=dialog] input:visible").first();
      if (!(await box.count())) { await page.keyboard.press("Escape"); continue; }
      await box.fill(name);
      await page.keyboard.press("Enter");
      await page.waitForTimeout(400);
      await page.keyboard.press("Escape");
    }
  });

  test("the report with nothing nested yet", async ({ page }) => {
    const r = section(page, /^report/i);
    if (await r.count()) await r.click();
    for (const name of [/nest report/i, /cost report/i]) {
      const b = page.getByRole("button", { name }).first();
      if (await b.count()) { await b.click(); await page.waitForTimeout(600); await page.keyboard.press("Escape"); }
    }
  });
});

test("New job: made, named, parts added from the panel, closed without saving", async ({ page }) => {
  await home(page);
  await go(page, "New job");
  await page.waitForTimeout(500);
  const tiles = page.locator(".part-row, .pl-row, [draggable=true]").first();
  if (await tiles.count()) await tiles.dblclick().catch(() => {});
  const tab = page.locator('[role="tab"]').last();
  const close = tab.locator("button").first();
  if (await close.count()) {
    await close.click();
    // a question about the unsaved job: refuse, then accept
    const dlg = page.locator(".dlg, [role=dialog]").first();
    if (await dlg.count()) { await page.keyboard.press("Escape"); await close.click(); await dlg.getByRole("button").last().click().catch(() => {}); }
  }
});

test("ten new jobs in a row get different numbers", async ({ page }) => {
  await home(page);
  const names: string[] = [];
  for (let i = 0; i < 10; i++) {
    await go(page, "New job");
    names.push((await page.locator('[role="tab"][aria-selected="true"]').first().textContent()) ?? "");
  }
  expect(new Set(names).size, names.join(", ")).toBe(names.length);
});

test("job search: odd search texts", async ({ page }) => {
  await home(page);
  await go(page, "Jobs");
  const box = page.locator("input[type=search], input[placeholder*='earch' i]").first();
  for (const q of ["26", "%", "_", "'", "\"", "\\", "(", "[", "*", "ščž", "a".repeat(500), " "]) {
    await box.fill(q);
    await page.waitForTimeout(150);
  }
});

test("the parts library: search and filters with odd input", async ({ page }) => {
  await home(page);
  await go(page, "Parts");
  const box = page.locator("input[type=search], input[placeholder*='earch' i]").first();
  for (const q of ["1625", "%%", "_", "' or 1=1", "<b>x</b>", "ščž", "   x   ", "a".repeat(400)]) {
    await box.fill(q);
    await page.waitForTimeout(150);
  }
  await waitToast(page, /.*/, 1).catch(() => {});
});
