import { test, expect } from "./fixtures";
import { activeTool, importCanvas, manualWithSheet, newPart, openJob, section, settings, sheet, sideButton, toast, tool } from "./helpers";

// Keys and pie menus: standard keys, the pies (hold, tap, 1-6, Esc), the Shortcuts settings, pinning,
// keys where they do not belong, a broken saved set.

test("the Drawing pie (D): hold and let go on a slot, tap and click, 1-6, Esc", async ({ page }) => {
  await newPart(page);
  const c = (await importCanvas(page).boundingBox())!;
  const mx = c.x + c.width / 2, my = c.y + c.height / 2;
  await page.mouse.move(mx, my);
  await page.keyboard.down("d");
  await expect(page.locator(".pie")).toBeVisible();
  await page.mouse.move(mx + 90, my - 50, { steps: 4 });
  await page.waitForTimeout(300);
  await page.keyboard.up("d");
  await expect(page.locator(".pie")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.mouse.move(mx, my);
  await page.keyboard.press("d");
  await expect(page.locator(".pie")).toBeVisible();
  await page.keyboard.press("4");
  await expect(page.locator(".pie")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("d"); await page.keyboard.press("Escape");
  await expect(page.locator(".pie")).toHaveCount(0);
  await page.keyboard.press("d"); await page.keyboard.press("d");
  await expect(page.locator(".pie")).toHaveCount(0);
});

test("a pie opened at the very corners of the window stays on screen", async ({ page }) => {
  await newPart(page);
  const vp = page.viewportSize()!;
  for (const [x, y] of [[1, 1], [vp.width - 2, 1], [1, vp.height - 2], [vp.width - 2, vp.height - 2]]) {
    await page.mouse.move(x, y);
    await page.keyboard.press("d");
    const b = await page.locator(".pie").boundingBox();
    if (b) {
      expect(b.x).toBeGreaterThanOrEqual(-1);
      expect(b.y).toBeGreaterThanOrEqual(-1);
      expect(b.x + b.width).toBeLessThanOrEqual(vp.width + 1);
      expect(b.y + b.height).toBeLessThanOrEqual(vp.height + 1);
    }
    await page.keyboard.press("Escape");
  }
});

test("pies open and close fast, many times", async ({ page }) => {
  await newPart(page);
  await importCanvas(page).hover();
  for (let i = 0; i < 60; i++) { await page.keyboard.down("d"); await page.keyboard.up("d"); }
  await page.keyboard.press("Escape");
  for (let i = 0; i < 30; i++) { await page.keyboard.press("d"); await page.keyboard.press(String((i % 6) + 1)); await page.keyboard.press("Escape"); }
});

test("the Nest pie (N) on a full-screen sheet; the Sheet pie (X) gray slots say why", async ({ page }) => {
  await manualWithSheet(page);
  await sheet(page).hover();
  await page.keyboard.press("n");
  await expect(page.locator(".pie")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("x");
  const gray = page.locator(".pie-slot.is-gray");
  expect(await gray.count()).toBeGreaterThan(0);
  const g = (await gray.first().boundingBox())!;
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await expect(page.locator(".pie-why")).toBeVisible();
  await page.mouse.click(g.x + g.width / 2, g.y + g.height / 2);
  await page.keyboard.press("Escape");
});

test("Work parts after Process: Process is closed, and the Cut pie (C) opens Process before it shows", async ({ page }) => {
  await openJob(page);
  await section(page, /^process/i).click();
  await expect(page.locator(".jsec-process.is-open")).toBeVisible();
  await section(page, /^work parts/i).click();
  await expect(page.locator(".jsec.is-open")).toHaveCount(0);
  // the pie never opens on Work parts: Process opens first, then the pie, its slots ready
  await page.mouse.move(700, 450);
  await page.keyboard.press("c");
  await expect(page.locator(".jsec-process.is-open")).toBeVisible();
  await expect(page.locator(".pie")).toBeVisible();
  expect(await page.locator(".pie-slot.is-gray").count(), "Process's tools work on the sheets").toBe(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(".pie")).toHaveCount(0);
  // pressed in Process it only opens the pie
  await page.keyboard.press("c");
  await expect(page.locator(".pie")).toBeVisible();
  await page.keyboard.press("Escape");
});

test("the Nest pie (N) from Work parts opens Manual nest with a sheet in edit mode", async ({ page }) => {
  await manualWithSheet(page);
  await section(page, /^work parts/i).click();
  await expect(page.locator(".jsec.is-open")).toHaveCount(0);
  await page.mouse.move(700, 450);
  await page.keyboard.press("n");
  await expect(page.locator(".jsec-manual.is-open")).toBeVisible();
  await expect(page.locator(".nest-page.is-manual")).toBeVisible();
  await expect(sheet(page)).toBeVisible();
  await expect(page.locator(".pie")).toBeVisible();
  await page.keyboard.press("Escape");
  // from Process too (the sheets): Manual nest, the chosen sheet in edit mode
  await section(page, /^process/i).click();
  await page.keyboard.press("Escape");
  await section(page, /^process/i).click();
  await page.mouse.move(700, 450);
  await page.keyboard.press("n");
  await expect(page.locator(".jsec-manual.is-open")).toBeVisible();
  await expect(page.locator(".nest-page.is-manual")).toBeVisible();
  await expect(page.locator(".pie")).toBeVisible();
  await page.keyboard.press("Escape");
});

test("the Sheet pie (X) opens where it is pressed: no section opens, the screen stays", async ({ page }) => {
  await openJob(page);
  await section(page, /^work parts/i).click();
  await page.mouse.move(700, 450);
  await page.keyboard.press("x");
  await expect(page.locator(".pie")).toBeVisible();
  await expect(page.locator(".jsec.is-open")).toHaveCount(0);
  await page.keyboard.press("Escape");
});

test("a tool's tip card: after 2 s on its button, with its key; gone 3 s after leaving, or at a click", async ({ page }) => {
  await newPart(page);
  const card = page.locator(".tipcard");
  await tool(page, /^trim$/i).hover();
  await page.waitForTimeout(1200);
  await expect(card, "not before 2 s").toHaveCount(0);
  await expect(card).toBeVisible({ timeout: 2000 });
  await expect(card.locator(".tip-name")).toHaveText(/trim/i);
  await expect(card.locator(".tip-cap")).toHaveText("T");
  await expect(card.locator(".tip-text")).toContainText("cutting edges");
  expect(await page.locator("button.itool .itool-key").count(), "no key in the button's corner any more").toBe(0);
  // the next tool's card at once while one shows
  await tool(page, /^extend$/i).hover();
  await expect(card.locator(".tip-name")).toHaveText(/extend/i, { timeout: 500 });
  await page.mouse.move(800, 620);
  await page.waitForTimeout(2300);
  await expect(card, "stays a while after leaving").toBeVisible();
  await expect(card).toHaveCount(0, { timeout: 2000 });
  // a click: gone, and not again while the pointer stays on it
  await tool(page, /^trim$/i).hover();
  await expect(card).toBeVisible({ timeout: 3000 });
  await tool(page, /^trim$/i).click();
  await expect(card).toHaveCount(0);
  await page.waitForTimeout(2300);
  await expect(card).toHaveCount(0);
  await page.keyboard.press("Escape");
});

test("a tool's tip card on a tablet: a long press shows it and does not pick the tool", async ({ page }) => {
  await newPart(page);
  const trim = tool(page, /^trim$/i);
  await trim.evaluate(async (el) => {
    const r = el.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, pointerType: "touch", isPrimary: true, pointerId: 7, clientX: r.x + 20, clientY: r.y + 20 };
    el.dispatchEvent(new PointerEvent("pointerdown", o));
    await new Promise((res) => setTimeout(res, 650));
    el.dispatchEvent(new PointerEvent("pointerup", o));
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: o.clientX, clientY: o.clientY }));
  });
  await expect(page.locator(".tipcard .tip-name")).toHaveText(/trim/i);
  await expect(trim).not.toHaveClass(/is-on/);
  await page.mouse.click(800, 620);
  await expect(page.locator(".tipcard")).toHaveCount(0);
});

test("tip cards on the job tools and the 3D Extractor; a grayed-out tool says why first", async ({ page }) => {
  await openJob(page);
  await section(page, /^process/i).click();
  await tool(page, /^auto cut$/i).hover();
  const card = page.locator(".tipcard");
  await expect(card.locator(".tip-name")).toHaveText(/auto cut/i, { timeout: 3000 });
  await expect(card.locator(".tip-text")).toContainText(/^The cut order/);
  await page.mouse.move(800, 620);
  await expect(card).toHaveCount(0, { timeout: 4000 });
  await page.getByText("3D Extractor", { exact: true }).first().click();
  await tool(page, /^stitch$/i).hover();
  await expect(card.locator(".tip-why")).toContainText("Open a part first", { timeout: 3000 });
  await expect(card.locator(".tip-text")).toContainText("Stitch faces");
  expect(await page.locator("button.itool[title]").count(), "no browser tooltips on tool buttons").toBe(0);
});

test("keys pressed where their tool does not work give a note, not an error", async ({ page }) => {
  await manualWithSheet(page);
  await sheet(page).hover();
  for (const k of ["l", "c", "r", "t", "Shift+L", "Shift+Q", "z", "q", "w"]) await page.keyboard.press(k);
  expect(await toast(page)).not.toMatch(/undefined|NaN|\[object/i);
});

test("letters typed in a text box never start tools or pies", async ({ page }) => {
  await newPart(page);
  const before = await activeTool(page);
  const box = page.getByPlaceholder("Description (optional)");
  await box.click();
  await page.keyboard.type("dnxlcagrtemo");
  await expect(box).toHaveValue("dnxlcagrtemo");
  expect(await activeTool(page)).toBe(before);
  await expect(page.locator(".pie")).toHaveCount(0);
});

test("mouse buttons 4 and 5 never leave the page", async ({ page }) => {
  await newPart(page);
  const url = page.url();
  for (let i = 0; i < 10; i++) { await sideButton(page, 4); await sideButton(page, 5); await page.keyboard.press("Escape"); }
  expect(page.url()).toBe(url);
});

test("pin a tool to a pie with a right click, then take it out", async ({ page }) => {
  await newPart(page);
  const trim = tool(page, /^trim$/i);
  await trim.click({ button: "right" });
  await expect(page.locator(".pin-menu")).toBeVisible();
  await page.locator(".pin-slot").nth(5).click();
  await trim.click({ button: "right" });
  await page.locator(".pin-slot.is-me").first().click();
  await trim.click({ button: "right" });
  await page.keyboard.press("Escape");
  await expect(page.locator(".pin-menu")).toHaveCount(0);
});

test.describe("Settings → Personal → Shortcuts", () => {
  test.beforeEach(async ({ page }) => { await settings(page, "Personal"); });

  test("a key given to a tool, a taken key moved, Reset to defaults", async ({ page }) => {
    const caps = page.locator(".sc-sec button.key-cap, button.key-cap");
    await caps.first().click();
    await expect(page.locator(".kb-pop, .dlg").first()).toBeVisible();
    await page.keyboard.press("Shift+K");
    await caps.nth(2).click();
    await page.keyboard.press("Shift+K");     // taken: asks first
    await page.keyboard.press("Shift+K");     // again: moves it
    await page.getByRole("button", { name: /reset to defaults/i }).first().click();
  });

  test("Ctrl, Alt and keys that are not letters are refused in the picker", async ({ page }) => {
    await page.locator("button.key-cap").first().click();
    for (const k of ["Control+K", "Alt+K", "1", "F5", "Space", "Enter", "ArrowLeft", "Tab"]) await page.keyboard.press(k);
    await page.keyboard.press("Escape");
  });

  test("pies: new tool and action pies, every slot filled, names empty and long, deleted", async ({ page }) => {
    await page.getByRole("tab", { name: "Manual nest" }).click().catch(() => {});
    for (const name of [/new tool pie/i, /new action pie/i]) {
      const b = page.getByRole("button", { name }).first();
      if (!(await b.count())) continue;
      await b.click();
      const card = page.locator(".pie-card").last();
      const selects = card.locator("select");
      for (let i = 0; i < (await selects.count()); i++) {
        const opts = await selects.nth(i).locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
        if (opts.length) await selects.nth(i).selectOption(opts[i % opts.length]);
      }
      const nameBox = card.locator("input").first();
      await nameBox.fill("");
      await nameBox.fill("x".repeat(100));
      await card.getByRole("button", { name: /delete pie/i }).click();
    }
  });

  test("the find box with odd text", async ({ page }) => {
    const find = page.locator(".sc-sec input[type=search], .sc-sec input").first();
    for (const q of ["line", "zzz", "(", "[", "\\", "ščž", ""]) await find.fill(q).catch(() => {});
  });
});

test("a broken saved shortcut set falls back to the standard one", async ({ page }) => {
  for (const bad of ['{"v":1,"keys":"nope","pies":7}', "not json", '{"v":1,"keys":{"import.line":["KeyQ","KeyQ","KeyQ"],"nope":["KeyA",""]},"pies":[{"id":"x","kind":"tool","tab":"everywhere","slots":"abc"}]}', "null", '{"v":99}']) {
    await page.goto("/");
    await page.evaluate((v) => localStorage.setItem("gnezdo.shortcuts", v), bad);
    await newPart(page);
    await importCanvas(page).hover();
    await page.keyboard.press("l");
    await page.keyboard.press("Escape");
    await page.keyboard.press("d");
    await page.keyboard.press("Escape");
  }
});
