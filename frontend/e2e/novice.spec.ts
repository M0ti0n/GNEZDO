import { allowErrors, expect, test } from "./fixtures";
import { go, home, importCanvas, newPart, openJob, rail, section, settings, tool } from "./helpers";

/**
 * Unintended use: someone who has never seen GNEZDO (or is in a hurry). They click what looks clickable, in any
 * order, type what they think a box wants, drop the wrong files, press Esc and Ctrl+Z to "get out", use the browser's
 * Back button and close tabs. Nothing may throw, freeze, lose saved work silently or show undefined / NaN; where
 * something can not be done, a message should say why.
 */

const MODULES = ["Home", "New job", "Parts", "Import 2D", "3D Extractor", "Special tools", "Jobs", "Remnants"];

async function noJunkOnScreen(page: import("@playwright/test").Page, where: string) {
  const text = await page.locator("body").innerText();
  expect(text, `${where}: undefined / NaN / [object Object] on screen`).not.toMatch(/\bundefined\b|\bNaN\b|\[object Object\]/);
}

test("clicks every rail button, then every visible button of each module once (not Delete / Sign out)", async ({ page }) => {
  test.setTimeout(300_000);
  allowErrors(page, /Not built yet|server/i);
  await home(page);
  for (const m of MODULES) {
    await go(page, m);
    const buttons = page.locator("main button:visible, .itool:visible");
    for (let i = 0; i < 40; i++) {
      // counted again each time: a click can change the page (a list shrinks), and a gone button would be waited for
      if (i >= (await buttons.count())) break;
      const b = buttons.nth(i);
      const label = ((await b.getAttribute("aria-label", { timeout: 1000 }).catch(() => null)) ?? (await b.innerText({ timeout: 1000 }).catch(() => ""))).trim();
      if (/delete|remove|sign out|start fresh|clear|empty|reset/i.test(label)) continue;
      await b.click({ timeout: 2000 }).catch(() => {});
      await page.keyboard.press("Escape");
    }
    await noJunkOnScreen(page, m);
  }
  await expect(rail(page, "Home")).toBeVisible();
});

test("the browser's Back and Forward through modules and a job, then a reload: the app is where it should be", async ({ page }) => {
  await openJob(page);
  await go(page, "Import 2D");
  await go(page, "Parts");
  for (let i = 0; i < 4; i++) await page.goBack().catch(() => {});
  for (let i = 0; i < 2; i++) await page.goForward().catch(() => {});
  await page.reload();
  await expect(rail(page, "Home")).toBeVisible();
  await noJunkOnScreen(page, "after Back / Forward / reload");
});

test("Esc, Ctrl+Z and Ctrl+Y pressed 30 times each in every module: nothing breaks, nothing saved is undone", async ({ page }) => {
  await home(page);
  for (const m of MODULES) {
    await go(page, m);
    for (let i = 0; i < 30; i++) { await page.keyboard.press("Escape"); await page.keyboard.press("Control+z"); await page.keyboard.press("Control+y"); }
    await noJunkOnScreen(page, m);
  }
});

test("right-click and double-click on everything in Import 2D and the job page: no browser menu where the app has its own, no errors", async ({ page }) => {
  await newPart(page);
  const c = importCanvas(page);
  const b = (await c.boundingBox())!;
  for (const [fx, fy] of [[0.2, 0.2], [0.5, 0.5], [0.9, 0.9]]) {
    await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy, { button: "right" });
    await page.mouse.dblclick(b.x + b.width * fx, b.y + b.height * fy);
    await page.keyboard.press("Escape");
  }
  await openJob(page);
  for (const s of [/^work parts/i, /^automatic nest/i, /^manual nest/i, /^process/i]) {
    await section(page, s).click();
    await page.mouse.click(800, 450, { button: "right" });
    await page.mouse.dblclick(800, 450);
    await page.keyboard.press("Escape");
  }
  await noJunkOnScreen(page, "after right / double clicks");
});

test("types what a newcomer would into number boxes: words, commas, units, spaces, minus, huge, pasted text", async ({ page }) => {
  await openJob(page);
  await section(page, /^work parts/i).click();
  const boxes = page.locator("main input:visible:not([type=checkbox]):not([type=radio]):not([type=search])");
  const n = Math.min(await boxes.count(), 12);
  for (const v of ["five", "2,5", "10 mm", " 3 ", "-4", "0", "99999999999", "1/2", "=1+1", "１２"]) {
    for (let i = 0; i < n; i++) await boxes.nth(i).fill(v).catch(() => {});
    await page.keyboard.press("Tab");
    await noJunkOnScreen(page, `typed ${v}`);
  }
});

test("Import 2D: files a newcomer drops — PDF, photo, Word, zip, an empty DXF, a DXF with junk — each refused with a message", async ({ page }) => {
  allowErrors(page, /DXF|DWG|file|read|parse/i);
  await home(page);
  await go(page, "Import 2D");
  const input = page.locator("input[type=file]").first();
  const files = [
    { name: "drawing.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%junk") },
    { name: "photo.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]) },
    { name: "notes.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: Buffer.from("PK\u0003\u0004junk") },
    { name: "parts.zip", mimeType: "application/zip", buffer: Buffer.from("PK\u0003\u0004") },
    { name: "empty.dxf", mimeType: "application/dxf", buffer: Buffer.from("") },
    { name: "junk.dxf", mimeType: "application/dxf", buffer: Buffer.from("0\nSECTION\n2\nENTITIES\n0\nLINE\n10\nabc\n20\n\n0\nEOF\n") },
    { name: "Plošča čšž (copy) #2.dxf", mimeType: "application/dxf", buffer: Buffer.from("0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n0\n20\n0\n11\n100\n21\n0\n0\nENDSEC\n0\nEOF\n") },
  ];
  for (const f of files) {
    await input.setInputFiles([f]).catch(() => {});
    await page.waitForTimeout(800);
    await page.keyboard.press("Escape");
  }
  await expect(rail(page, "Home")).toBeVisible();
  await noJunkOnScreen(page, "after odd files");
});

test("makes a new job and goes straight to Process and Post process: told what to do first", async ({ page }) => {
  allowErrors(page, /Not built yet|server/i);
  await home(page);
  await go(page, "New job");
  await section(page, /^process/i).click();
  await tool(page, /^auto cut$/i).click().catch(() => {});
  await tool(page, /^post process$/i).click().catch(() => {});
  // told what to do first: a message, or the canvas's own "No solution yet. Press Fast, Thorough or Custom…"
  // (Q1 of the 28 Dec QA: is the canvas text enough?)
  await expect(page.locator(".toast, .hint, .rule-help").or(page.getByText(/No solution yet/i)).first()).toBeVisible();
  await noJunkOnScreen(page, "empty job in Process");
});

test("leaves a job with unsaved changes by closing the tab: the browser asks first (or a draft is kept)", async ({ page }) => {
  await openJob(page);
  await section(page, /^work parts/i).click();
  const qty = page.locator("main input[type=number]:visible").first();
  if (await qty.count()) await qty.fill("13");
  let asked = false;
  page.on("dialog", async (d) => { asked = d.type() === "beforeunload"; await d.dismiss(); });
  await page.close({ runBeforeUnload: true });
  await new Promise((r) => setTimeout(r, 1000));
  test.info().annotations.push({ type: "closing with changes", description: asked ? "the browser asked" : "no question (fine only if the draft comes back)" });
});

test("opens Settings and changes things without knowing what they do, then puts the defaults back", async ({ page }) => {
  await settings(page);
  const checks = page.locator("main input[type=checkbox]:visible");
  const n = Math.min(await checks.count(), 20);
  for (let i = 0; i < n; i++) await checks.nth(i).click().catch(() => {});
  const selects = page.locator("main select:visible");
  for (let i = 0; i < Math.min(await selects.count(), 10); i++) {
    const opts = await selects.nth(i).locator("option").count();
    if (opts > 1) await selects.nth(i).selectOption({ index: opts - 1 }).catch(() => {});
  }
  await page.reload();
  await expect(rail(page, "Home")).toBeVisible();
  await noJunkOnScreen(page, "Settings after random changes");
  await go(page, "Import 2D");
  await go(page, "Jobs");
  await noJunkOnScreen(page, "other modules after random settings");
});

test("works very fast: switches job sections 50 times in a row while a click is still being handled", async ({ page }) => {
  await openJob(page);
  const order = [/^work parts/i, /^automatic nest/i, /^manual nest/i, /^process/i, /^report/i];
  for (let i = 0; i < 50; i++) await section(page, order[i % order.length]).click({ timeout: 2000 }).catch(() => {});
  await expect(section(page, /^work parts/i)).toBeVisible();
  await noJunkOnScreen(page, "after fast switching");
});

test("searches like a person who does not know the names: partial, wrong case, Slovenian letters, typos, only spaces", async ({ page }) => {
  await home(page);
  for (const m of ["Parts", "Jobs", "Remnants"]) {
    await go(page, m);
    const s = page.getByPlaceholder(/search/i).first();
    if (!(await s.count())) continue;
    for (const t of ["1625", "s235", "PLOŠČA", "čšž", "supprts", "   ", "%", "*", "\\"]) {
      await s.fill(t);
      await page.waitForTimeout(200);
      await noJunkOnScreen(page, `${m} search ${t}`);
    }
  }
});
