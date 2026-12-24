import { test, expect } from "./fixtures";
import { autoCutSheet, dropPart, manualWithSheet, partIds, section, sheet, toast, waitToast } from "./helpers";

// Process: Auto cut, the deletes and undo, Micro joint, leads, simulation, on small and empty sheets.

async function processedSheet(page: import("@playwright/test").Page, parts = 3) {
  await manualWithSheet(page);
  const [support, plate] = await partIds(page);
  for (let i = 0; i < parts; i++) await dropPart(page, plate, 0.12 + i * 0.13, 0.25);
  if (support) await dropPart(page, support, 0.35, 0.6);
  await autoCutSheet(page);
}

test("Auto cut, Delete process, Undo the last delete (the Sheet pie, X)", async ({ page }) => {
  await processedSheet(page);
  const b = (await sheet(page).boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.keyboard.press("x"); await page.keyboard.press("1");
  await waitToast(page, /deleted/i);
  await page.keyboard.press("x"); await page.keyboard.press("4");
  await waitToast(page, /brought back/i);
});

test("Auto cut on an empty sheet", async ({ page }) => {
  await manualWithSheet(page);
  const b = (await sheet(page).boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.keyboard.press("x"); await page.keyboard.press("2"); await page.keyboard.press("s");
  await page.waitForTimeout(2000);
  expect(await toast(page)).not.toMatch(/undefined|NaN|\[object/i);
});

test("the Auto cut second key: any other key cancels", async ({ page }) => {
  await processedSheet(page, 1);
  await page.keyboard.press("x"); await page.keyboard.press("2"); await page.keyboard.press("q");
  await waitToast(page, /cancelled/i);
});

test("deletes with nothing to delete, undo with nothing deleted", async ({ page }) => {
  await manualWithSheet(page);
  await sheet(page).hover();
  for (const d of ["1", "3", "4", "5"]) { await page.keyboard.press("x"); await page.keyboard.press(d); await page.waitForTimeout(200); }
});

test("Auto cut twice, delete twice, undo twice", async ({ page }) => {
  await processedSheet(page);
  await autoCutSheet(page);
  for (const d of ["1", "1", "4", "4"]) { await page.keyboard.press("x"); await page.keyboard.press(d); await page.waitForTimeout(300); }
});

test("parts moved after processing, then Undo the last delete", async ({ page }) => {
  await processedSheet(page);
  await page.keyboard.press("x"); await page.keyboard.press("1");
  await sheet(page).locator(".mn-part").first().click();
  for (let i = 0; i < 10; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("x"); await page.keyboard.press("4");
  await page.waitForTimeout(400);
  expect(await toast(page)).toMatch(/brought back|Nothing|changed/i);
});

test.describe("Process tools on a processed sheet", () => {
  test.beforeEach(async ({ page }) => {
    await processedSheet(page);
    await section(page, /^process/i).click();
    await page.waitForTimeout(800);
  });

  for (const mode of ["Corners", "Sides", "Opposite sides X", "Opposite sides Y", "Opposite corners X", "Opposite corners Y"]) {
    for (const keep of [false, true]) {
      test(`Micro joint ${mode}, keep the lead ${keep ? "on" : "off"}`, async ({ page }) => {
        await page.getByRole("button", { name: /^micro joint/i }).first().click();
        const box = page.getByLabel("Keep the original lead in / out");
        if (keep) await box.check(); else await box.uncheck();
        await page.getByRole("button", { name: mode, exact: true }).click();
        const parts = sheet(page).locator(".mn-part");
        const n = Math.min(await parts.count(), 4);
        for (let i = 0; i < n; i++) {
          const b = (await parts.nth(i).boundingBox())!;
          await page.mouse.click(b.x + 1, b.y + b.height / 2);   // on the outline's left edge
        }
        await page.getByRole("button", { name: /^reset$/i }).first().click().catch(() => {});
      });
    }
  }

  test("Micro joint length: odd values", async ({ page }) => {
    await page.getByRole("button", { name: /^micro joint/i }).first().click();
    const len = page.getByLabel(/micro joint length/i).first();
    for (const v of ["0", "-1", "1000", "abc", "", "0.01", "1,5"]) { await len.fill(v).catch(() => {}); await page.keyboard.press("Tab"); }
  });

  test("every process tool opens, its panel closes", async ({ page }) => {
    const tools = page.locator(".job-strip button.itool, .jt-tools button.itool, button.itool:visible");
    const n = Math.min(await tools.count(), 20);
    for (let i = 0; i < n; i++) { await tools.nth(i).click().catch(() => {}); await page.waitForTimeout(150); await page.keyboard.press("Escape"); }
  });

  test("simulation: start, stop, start again, leave the section while it runs", async ({ page }) => {
    const sim = page.getByRole("button", { name: /^simulation/i }).first();
    if (!(await sim.count())) test.skip();
    await sim.click();
    const play = page.locator(".sim button").first();
    await play.click(); await page.waitForTimeout(800);
    await play.click(); await play.click();
    await section(page, /^manual nest/i).click();
    await section(page, /^process/i).click();
  });

  test("Process del panel: every button, then UNDO DELETE", async ({ page }) => {
    await page.getByRole("button", { name: /^process del/i }).first().click();
    for (const name of [/remnant/i, /cut path/i, /both|all/i]) {
      const b = page.getByRole("button", { name }).first();
      if (!(await b.count())) continue;
      await b.click();
      const ok = page.locator(".dlg button.btn-save, [role=dialog] button").last();
      if (await ok.count()) await ok.click().catch(() => {});
    }
    const undo = page.getByRole("button", { name: /undo delete/i }).first();
    if (await undo.count()) await undo.click();
  });
});
