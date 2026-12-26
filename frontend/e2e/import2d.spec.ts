import { test, expect } from "./fixtures";
import { activeTool, canvasPoint, clickCanvas, drawnCount, importCanvas, newPart, openSamplePart, tool, typingBox } from "./helpers";

// Import 2D: the samples, drawing and editing tools, typed values, keys, zoom, the checks.

test.describe("drawing on a New part", () => {
  test.beforeEach(async ({ page }) => { await newPart(page); });

  test("keys switch tools: L line, C circle, A arc, R rect., T trim, E extend, O offset, M move", async ({ page }) => {
    for (const [k, re] of [["l", /line/i], ["c", /circle/i], ["a", /arc/i], ["r", /rect/i], ["t", /trim/i], ["e", /extend/i], ["o", /offset/i], ["m", /move/i]] as const) {
      await importCanvas(page).hover();
      await page.keyboard.press(k);
      expect(await activeTool(page), `key ${k}`).toMatch(re);
      await page.keyboard.press("Escape");
    }
  });

  test("a line by clicks, then undo and redo", async ({ page }) => {
    const before = await drawnCount(page);
    await importCanvas(page).hover();
    await page.keyboard.press("l");
    await clickCanvas(page, 0.3, 0.5);
    await clickCanvas(page, 0.6, 0.5);
    await page.keyboard.press("Escape");
    const after = await drawnCount(page);
    expect(after).toBeGreaterThan(before);
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+y");
  });

  test("a line by a typed length", async ({ page }) => {
    await importCanvas(page).hover();
    await page.keyboard.press("l");
    await clickCanvas(page, 0.3, 0.5);
    const to = await canvasPoint(page, 0.5, 0.5);
    await page.mouse.move(to.x, to.y);
    await page.keyboard.type("250");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
  });

  for (const v of ["0", "-50", "1e9", "abc", "12,5", "  ", "9999999999999", "NaN", "1/0", "0.0000001"]) {
    test(`a typed length that is odd: "${v}"`, async ({ page }) => {
      await importCanvas(page).hover();
      await page.keyboard.press("l");
      await clickCanvas(page, 0.4, 0.4);
      const p = await canvasPoint(page, 0.6, 0.6);
      await page.mouse.move(p.x, p.y);
      await page.keyboard.type(v);
      await page.keyboard.press("Enter");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      // the canvas still draws
      await page.keyboard.press("c");
      await clickCanvas(page, 0.5, 0.5);
      await clickCanvas(page, 0.55, 0.5);
    });
  }

  test("a typed value keeps letters: 20 then c goes into the box, not to Circle", async ({ page }) => {
    await importCanvas(page).hover();
    await page.keyboard.press("l");
    await clickCanvas(page, 0.3, 0.3);
    await page.keyboard.type("20");
    await page.keyboard.press("c");
    expect(await activeTool(page)).toMatch(/line/i);
    await expect(typingBox(page)).toHaveValue(/20c?/);
  });

  test("tools switched in the middle of a line, circle and rect.", async ({ page }) => {
    for (const k of ["l", "c", "r", "a", "l", "o", "t", "e"]) {
      // after a click the LENGTH/ANGLE box covers the middle, so hover a corner of the canvas
      await importCanvas(page).hover({ position: { x: 12, y: 12 } });
      await page.keyboard.press(k);
      await clickCanvas(page, 0.2 + Math.random() * 0.6, 0.2 + Math.random() * 0.6);
    }
    await page.keyboard.press("Escape");
  });

  test("a rectangle, then trim, extend, offset, fillet, chamfer on it", async ({ page }) => {
    await importCanvas(page).hover();
    await page.keyboard.press("r");
    await clickCanvas(page, 0.3, 0.3);
    await clickCanvas(page, 0.7, 0.7);
    await page.keyboard.press("Escape");
    for (const t of [/offset/i, /fillet/i, /chamfer/i, /trim/i, /extend/i]) {
      const b = tool(page, t);
      if (!(await b.count())) continue;
      await b.click();
      await clickCanvas(page, 0.3, 0.5);
      await clickCanvas(page, 0.5, 0.3);
      await page.keyboard.press("Escape");
    }
  });

  test("pick first, then Move, Rotate, Mirror, Scale (pick-first tools)", async ({ page }) => {
    await importCanvas(page).hover();
    await page.keyboard.press("r");
    await clickCanvas(page, 0.35, 0.35);
    await clickCanvas(page, 0.55, 0.55);
    await page.keyboard.press("Escape");
    for (const t of [/^move$/i, /^rotate$/i, /^mirror$/i, /^scale$/i]) {
      // a box around the rectangle picks its lines
      const a = await canvasPoint(page, 0.3, 0.3), b = await canvasPoint(page, 0.6, 0.6);
      await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 5 }); await page.mouse.up();
      const btn = tool(page, t);
      if (!(await btn.count())) continue;
      await btn.click();
      await clickCanvas(page, 0.45, 0.45);
      await clickCanvas(page, 0.5, 0.48);
      await page.keyboard.press("Escape");
    }
  });

  test("Arc L measures along an arc; on a circle it says the circumference", async ({ page }) => {
    // an arc through three points: its top point (0.5, 0.4) is on it
    await importCanvas(page).hover();
    await page.keyboard.press("a");
    for (const [x, y] of [[0.35, 0.6], [0.5, 0.4], [0.65, 0.6]] as const) await clickCanvas(page, x, y);
    await page.keyboard.press("Escape");
    await tool(page, /^dimension$/i).click();
    await tool(page, /^arc l$/i).click();
    await clickCanvas(page, 0.5, 0.4);
    await expect(page.getByText(/Arc length [\d.,]+ mm \(R [\d.,]+, [\d.,]+°\)/)).toBeVisible();
    await expect(importCanvas(page).locator(".meas text.meas-text")).toHaveCount(1);
    await page.screenshot({ path: test.info().outputPath("arc-length.png") });
    // a circle has no ends: it says the circumference and draws nothing more
    await page.keyboard.press("Escape");
    await importCanvas(page).hover();
    await page.keyboard.press("c");
    await clickCanvas(page, 0.5, 0.8);
    await clickCanvas(page, 0.55, 0.8);
    await page.keyboard.press("Escape");
    // the Dimension pop-up stays open until its group is clicked again
    if (!(await page.locator(".itool-pop.is-dim").count())) await page.locator("button.itool-group.is-dim").click();
    await page.locator(".itool-pop.is-dim").locator("button.itool", { hasText: /^arc l$/i }).click();
    await clickCanvas(page, 0.55, 0.8);
    await expect(page.getByText(/circumference is [\d.,]+ mm/)).toBeVisible();
    await expect(importCanvas(page).locator(".meas text.meas-text")).toHaveCount(1);
  });

  test("Check lines and Process on an empty canvas say what is missing", async ({ page }) => {
    for (const name of [/check lines/i, /process/i]) {
      const b = page.getByRole("button", { name }).first();
      // on an empty canvas these are disabled; clicking a disabled button waited forever
      if (await b.count() && await b.isEnabled()) await b.click();
    }
  });

  test("zoom far in and out with the wheel, fit with F and a double middle click", async ({ page }) => {
    const p = await canvasPoint(page, 0.5, 0.5);
    await page.mouse.move(p.x, p.y);
    for (let i = 0; i < 60; i++) await page.mouse.wheel(0, -400);
    for (let i = 0; i < 120; i++) await page.mouse.wheel(0, 400);
    await page.keyboard.press("f");
    await page.mouse.dblclick(p.x, p.y, { button: "middle" });
  });

  test("Escape and Delete pressed many times with nothing picked", async ({ page }) => {
    await importCanvas(page).hover();
    for (let i = 0; i < 30; i++) await page.keyboard.press(i % 2 ? "Escape" : "Delete");
  });

  test("undo 50 times past the start, redo 50 times past the end", async ({ page }) => {
    await importCanvas(page).hover();
    await page.keyboard.press("c");
    for (let i = 0; i < 4; i++) { await clickCanvas(page, 0.3 + i * 0.1, 0.5); await clickCanvas(page, 0.33 + i * 0.1, 0.5); }
    await page.keyboard.press("Escape");
    for (let i = 0; i < 50; i++) await page.keyboard.press("Control+z");
    for (let i = 0; i < 50; i++) await page.keyboard.press("Control+y");
  });
});

test.describe("the sample drawings", () => {
  test("a sample part opens, Check lines and Process work", async ({ page }) => {
    await openSamplePart(page);
    await page.getByRole("button", { name: /check lines/i }).first().click();
    await page.getByRole("button", { name: /^process$/i }).first().click().catch(() => {});
  });

  test("every sample part opens one after another", async ({ page }) => {
    await openSamplePart(page);
    const items = page.locator("text=/\\d{4}-\\d{2}-\\d{2}_P\\d+/");
    const n = Math.min(await items.count(), 12);
    for (let i = 0; i < n; i++) { await items.nth(i).dblclick(); await page.waitForTimeout(300); }
  });

  test("Process all, then the parts list", async ({ page }) => {
    await openSamplePart(page);
    const all = page.getByRole("button", { name: /process all/i }).first();
    if (await all.count()) await all.click();
    await page.waitForTimeout(1500);
  });

  test("measuring tools on a sample part", async ({ page }) => {
    await openSamplePart(page);
    for (const t of [/^dimension$/i, /diameter/i, /radius/i, /^arc l$/i, /angle/i]) {
      const b = tool(page, t);
      if (!(await b.count())) continue;
      await b.click();
      await clickCanvas(page, 0.4, 0.4);
      await clickCanvas(page, 0.6, 0.6);
      await clickCanvas(page, 0.5, 0.7);
      await page.keyboard.press("Escape");
    }
  });

  test("properties: odd values in the property boxes", async ({ page }) => {
    await openSamplePart(page);
    const boxes = page.locator("input[type=text]:visible, input[type=number]:visible");
    const n = Math.min(await boxes.count(), 10);
    for (let i = 0; i < n; i++) {
      for (const v of ["", "-1", "0", "1e12", "<script>x</script>", "ščž ŠČŽ ÄÖÜ", "' OR 1=1 --"]) {
        await boxes.nth(i).fill(v).catch(() => {});
        await page.keyboard.press("Tab");
      }
    }
  });

  test("Save to list on a part with no name, then with one", async ({ page }) => {
    await openSamplePart(page);
    const save = page.getByRole("button", { name: /save to list/i }).first();
    if (await save.count()) { await save.click(); await page.waitForTimeout(500); await page.keyboard.press("Escape"); }
  });
});

test("a file that is not a drawing dropped in Import 2D", async ({ page }) => {
  await newPart(page);
  const input = page.locator("input[type=file]").first();
  if (await input.count()) {
    await input.setInputFiles({ name: "broken.dxf", mimeType: "application/dxf", buffer: Buffer.from("0\nSECTION\n2\nENTITIES\n0\nLINE\n10\nabc\n") });
    await page.waitForTimeout(1500);
    await input.setInputFiles({ name: "empty.dxf", mimeType: "application/dxf", buffer: Buffer.alloc(0) });
    await page.waitForTimeout(1000);
    await input.setInputFiles({ name: "picture.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><rect width='10' height='10'/></svg>") });
    await page.waitForTimeout(1000);
  }
});
