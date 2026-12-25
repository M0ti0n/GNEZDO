import { test, expect } from "./fixtures";
import { dropPart, fillGrid, manualWithSheet, partIds, placed, selectAllOnSheet, sheet, toast } from "./helpers";

// Manual nest: sheets, dropping parts, moving, stacking, arranging, deleting, undo; edge cases.

test.describe("a sheet in Manual nest", () => {
  test.beforeEach(async ({ page }) => { await manualWithSheet(page); });

  test("a part dropped on the sheet, then moved with the arrow keys", async ({ page }) => {
    const [, plate] = await partIds(page);
    await dropPart(page, plate, 0.3, 0.3);
    expect(await placed(page)).toBe(1);
    await sheet(page).locator(".mn-part").first().click();
    for (const k of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) for (let i = 0; i < 25; i++) await page.keyboard.press(k);
  });

  test("dropped off the sheet, on its edge, on another part", async ({ page }) => {
    const [, plate] = await partIds(page);
    for (const [fx, fy] of [[-0.2, 0.5], [1.3, 0.5], [0.5, -0.3], [0.5, 1.4], [0, 0], [1, 1], [0.5, 0.5], [0.5, 0.5], [0.51, 0.5]]) await dropPart(page, plate, fx, fy);
    expect(await toast(page)).not.toMatch(/undefined|NaN|\[object/i);
  });

  test("the sheet filled (more drops than the part's quantity)", async ({ page }) => {
    const [, plate] = await partIds(page);
    await fillGrid(page, plate, 12, 6);
    const n = await placed(page);
    expect(n).toBeGreaterThan(5);
  });

  test("select all, then stack, arrange, mirror and delete", async ({ page }) => {
    const [, plate] = await partIds(page);
    for (let i = 0; i < 3; i++) await dropPart(page, plate, 0.15 + i * 0.12, 0.3);
    const keys = ["a", "g"];  // Arrange, Stack grid (standard keys)
    for (const k of keys) {
      await selectAllOnSheet(page);
      await sheet(page).hover();
      await page.keyboard.press(k);
      await page.waitForTimeout(600);
    }
    for (const name of [/stack v/i, /stack h/i, /mirror v/i, /mirror h/i]) {
      await selectAllOnSheet(page);
      const b = page.getByRole("button", { name }).first();
      if (await b.count()) { await b.click(); await page.waitForTimeout(400); }
    }
    await selectAllOnSheet(page);
    await page.keyboard.press("Delete");
    expect(await placed(page)).toBe(0);
    await page.keyboard.press("Control+z");
    expect(await placed(page)).toBeGreaterThan(0);
  });

  test("stack and arrange with nothing selected", async ({ page }) => {
    await sheet(page).hover();
    for (const k of ["a", "g", "Delete", "Control+a", "Control+c", "Control+v"]) await page.keyboard.press(k);
    for (const name of [/stack v/i, /stack h/i, /stack grid/i, /arrange/i, /align/i, /common cut/i]) {
      const b = page.getByRole("button", { name }).first();
      if (await b.count()) await b.click().catch(() => {});
    }
  });

  test("Ctrl+C / Ctrl+V many copies, then undo all", async ({ page }) => {
    const [, plate] = await partIds(page);
    await dropPart(page, plate, 0.2, 0.2);
    await sheet(page).locator(".mn-part").first().click();
    await page.keyboard.press("Control+c");
    for (let i = 0; i < 25; i++) await page.keyboard.press("Control+v");
    for (let i = 0; i < 40; i++) await page.keyboard.press("Control+z");
    for (let i = 0; i < 40; i++) await page.keyboard.press("Control+y");
  });

  test("a part dragged with the mouse far off the sheet and back", async ({ page }) => {
    const [, plate] = await partIds(page);
    await dropPart(page, plate, 0.4, 0.4);
    const part = sheet(page).locator(".mn-part").first();
    const b = (await part.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(5, 5, { steps: 10 });
    await page.mouse.move(b.x + b.width / 2 + 40, b.y + b.height / 2, { steps: 10 });
    await page.mouse.up();
    await page.keyboard.press("Escape");
  });

  test("a second and third sheet, the sheet grid and back to full screen", async ({ page }) => {
    for (let i = 0; i < 2; i++) {
      await page.getByRole("button", { name: /^add sheet/i }).first().click();
      await page.getByLabel("Material", { exact: true }).fill("S235");
      await page.getByLabel("Thickness in mm", { exact: true }).fill("8");
      await page.locator("button.btn-save", { hasText: /add sheet/i }).click();
    }
    await page.keyboard.press("Escape");
    const back = page.getByRole("button", { name: /^back$/i }).first();
    if (await back.count()) await back.click();
  });

  test("zoom on the sheet far in and out, fit", async ({ page }) => {
    const b = (await sheet(page).boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    for (let i = 0; i < 50; i++) await page.mouse.wheel(0, -500);
    for (let i = 0; i < 100; i++) await page.mouse.wheel(0, 500);
    await page.keyboard.press("f");
  });

  test("parts of another material dropped on the sheet", async ({ page }) => {
    const ids = await partIds(page);
    for (const id of ids) await dropPart(page, id, 0.5, 0.5);
    expect(await toast(page)).not.toMatch(/undefined|NaN/);
  });
});
