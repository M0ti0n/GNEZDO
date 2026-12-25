import { test, expect } from "./fixtures";
import { go, home, settings } from "./helpers";

// 3D Extractor, Special tools, Remnants, Settings fields: files and values that are wrong on purpose.

/** A STEP file with no shapes in it (valid header, empty data). */
const EMPTY_STEP = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION((''),'2;1');
FILE_NAME('empty.stp','2026-12-25T00:00:00',(''),(''),'','','');
FILE_SCHEMA(('AUTOMOTIVE_DESIGN'));
ENDSEC;
DATA;
ENDSEC;
END-ISO-10303-21;
`;

test("3D Extractor: an empty STEP, a broken one, a file that is not STEP", async ({ page }) => {
  await home(page);
  await go(page, "3D Extractor");
  const input = page.locator("input[type=file][accept*='.st']").first();
  await input.setInputFiles({ name: "empty.stp", mimeType: "application/step", buffer: Buffer.from(EMPTY_STEP) });
  await page.waitForTimeout(1500);
  await input.setInputFiles({ name: "broken.step", mimeType: "application/step", buffer: Buffer.from("ISO-10303-21;\nDATA;\n#1=CARTESIAN_POINT('',(0.,0.,\n") });
  await page.waitForTimeout(1500);
  await input.setInputFiles({ name: "photo.stp", mimeType: "application/step", buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70]) });
  await page.waitForTimeout(1500);
});

test("Special tools: every tool opens; its value boxes take odd values", async ({ page }) => {
  await home(page);
  await go(page, "Special tools");
  const tiles = page.locator("main button:visible, .st-tile:visible");
  const n = Math.min(await tiles.count(), 12);
  for (let i = 0; i < n; i++) {
    await tiles.nth(i).click().catch(() => {});
    await page.waitForTimeout(300);
    const boxes = page.locator("input:visible");
    const m = Math.min(await boxes.count(), 8);
    for (let j = 0; j < m; j++) {
      for (const v of ["0", "-10", "1e7", "abc", "", "0.001"]) { await boxes.nth(j).fill(v).catch(() => {}); await page.keyboard.press("Tab"); }
    }
    await page.keyboard.press("Escape");
  }
});

test("Remnants: a remnant drawing that is broken", async ({ page }) => {
  await home(page);
  await go(page, "Remnants");
  const input = page.locator("input[type=file][accept*='.dxf']").first();
  if (await input.count()) {
    await input.setInputFiles({ name: "rem.dxf", mimeType: "application/dxf", buffer: Buffer.from("garbage") });
    await page.waitForTimeout(1200);
  }
});

test("Settings, Machines: odd values in every number box, a machine added and removed", async ({ page }) => {
  await settings(page, "Machines");
  const boxes = page.locator("input[type=number]:visible, input[inputmode=decimal]:visible, input[inputmode=numeric]:visible");
  const n = Math.min(await boxes.count(), 20);
  for (let i = 0; i < n; i++) for (const v of ["-1", "0", "99999", "abc", ""]) { await boxes.nth(i).fill(v).catch(() => {}); await page.keyboard.press("Tab"); }
  const add = page.getByRole("button", { name: /add machine|new machine/i }).first();
  if (await add.count()) await add.click();
});

test("Settings, Rules and Stock: odd values everywhere", async ({ page }) => {
  for (const s of ["Rules", "Stock and remnants"]) {
    await settings(page, s);
    const boxes = page.locator("main input:visible, .settings input:visible");
    const n = Math.min(await boxes.count(), 25);
    for (let i = 0; i < n; i++) {
      if (i >= await boxes.count()) break;  // a ticked box hides the fields under it, so there are fewer now
      const type = await boxes.nth(i).getAttribute("type");
      if (type === "checkbox" || type === "radio") { await boxes.nth(i).click().catch(() => {}); continue; }
      for (const v of ["-5", "0", "1e9", "x", ""]) { await boxes.nth(i).fill(v).catch(() => {}); await page.keyboard.press("Tab"); }
    }
  }
});

test("Settings, Rules: every option stays inside its card; a click never scrolls the page sideways", async ({ page }) => {
  for (const width of [1280, 1600, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await settings(page, "Rules");
    const hv = page.getByText("Horizontal / vertical", { exact: true }).first();
    await hv.scrollIntoViewIfNeeded();
    await hv.click();
    const r = await page.evaluate(() => {
      const m = (document.querySelector("main.page") ?? document.scrollingElement) as HTMLElement;
      const out = [...document.querySelectorAll("section.rule")].flatMap((sec) => {
        const box = sec.getBoundingClientRect();
        return [...sec.querySelectorAll("label")].filter((l) => l.getBoundingClientRect().right > box.right + 1).map((l) => l.textContent?.trim());
      });
      return { wide: m.scrollWidth - m.clientWidth, left: m.scrollLeft, out };
    });
    expect(r.out, `options outside their card at ${width} px`).toEqual([]);
    expect(r.left, `page scrolled sideways at ${width} px`).toBe(0);
    expect(r.wide, `page wider than the window at ${width} px`).toBeLessThanOrEqual(1);
    await hv.click();   // back as it was
  }
});

test("Settings, Data: importing a settings file that is not one", async ({ page }) => {
  await settings(page, "Data");
  const input = page.locator("input[type=file]").first();
  if (await input.count()) {
    for (const [name, body] of [["s.json", "{"], ["s.json", "[]"], ["s.json", '{"machines":"x","rules":null}'], ["s.zip", "PK\u0003\u0004broken"]] as const) {
      await input.setInputFiles({ name, mimeType: "application/octet-stream", buffer: Buffer.from(body) });
      await page.waitForTimeout(600);
      await page.keyboard.press("Escape");
    }
  }
});

test("Settings, Technology: a broken table file", async ({ page }) => {
  await settings(page, "Machines");
  const input = page.locator("input[type=file][accept*='.csv']").first();
  if (await input.count()) {
    await input.setInputFiles({ name: "tech.csv", mimeType: "text/csv", buffer: Buffer.from("thickness;speed\nabc;;;\n\u0000\u0001") });
    await page.waitForTimeout(800);
  }
  void expect;
});
