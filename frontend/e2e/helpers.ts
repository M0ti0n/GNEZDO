import { expect, type Locator, type Page } from "@playwright/test";

/*
 * Shared steps and selectors. When the app's markup changes, fix it here, not in every spec.
 * The demo (VITE_USE_API=false) keeps its data in the browser's storage: each test starts on a fresh page
 * (its own context), so tests do not see each other's changes.
 */

// ---------------------------------------------------------------- navigation

/** The left rail's buttons (Home, New job, Parts, Import 2D, 3D Extractor, Special tools, Jobs, Remnants). */
// Parts, Jobs and Remnants have long titles ("Imported parts: …", "Job search",
// "Remnant search"), so the title match missed them; match the visible label of the rail button instead.
export const rail = (page: Page, name: string): Locator =>
  page.locator("button.rail-btn").filter({ has: page.locator(":scope > span", { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }) }).first();

export async function home(page: Page) {
  await page.goto("/");
  await expect(rail(page, "Home")).toBeVisible();
}

export async function go(page: Page, name: string) {
  await rail(page, name).click();
  await page.waitForTimeout(300);
  // New job opens a dialog (Job name, Machine); make the job, as a person would.
  if (name === "New job") {
    const create = page.locator(".nj-dlg button[type=submit]");
    if (await create.count()) { await create.click(); await page.waitForTimeout(300); }
  }
}

/** Settings (the GNEZDO name in the top bar), then one of its sections. */
export async function settings(page: Page, section?: string) {
  // called first thing in a test the page is still blank; open the app first.
  if (!(await page.locator("button.brand").count())) await home(page);
  await page.locator("button.brand").click();
  if (section) await page.getByRole("button", { name: section, exact: true }).or(page.getByText(section, { exact: true })).first().click();
  await page.waitForTimeout(300);
}

/** The short note at the bottom (toast), "" when none. */
export const toast = async (page: Page) => (await page.locator(".toast").allTextContents()).join(" / ").trim();

export async function waitToast(page: Page, re: RegExp, timeout = 8000) {
  await expect(page.locator(".toast")).toContainText(re, { timeout });
}

// ---------------------------------------------------------------- Import 2D

/** Import 2D with the two sample drawings loaded, and one part open on the canvas. */
export async function openSamplePart(page: Page, part = "1625-25-01_P2_5pcs") {
  await home(page);
  await go(page, "Import 2D");
  await page.getByText("Try it with two sample drawings").click();
  await page.getByText(part).first().dblclick();
  await expect(importCanvas(page)).toBeVisible();
  await page.waitForTimeout(500);
}

/** An empty canvas (New part). */
export async function newPart(page: Page) {
  await home(page);
  await go(page, "Import 2D");
  await page.getByRole("button", { name: "New part", exact: true }).first().click();
  await expect(importCanvas(page)).toBeVisible();
}

export const importCanvas = (page: Page) => page.locator("svg.drawing").first();

/** A tool button of the Import 2D strip by its label (groups open first when needed). */
export const tool = (page: Page, label: string | RegExp) =>
  page.locator("button.itool", { has: page.locator(".itool-label", { hasText: label }) }).first();

/** The tool turned on now (its label), or "". */
export const activeTool = async (page: Page) => (await page.locator("button.itool.is-on .itool-label").allTextContents()).join(",");

/** The typing box of a drawing tool (length, radius ...). */
// .dyn-in is the box around the fields; the value is in its input.
export const typingBox = (page: Page) => page.locator(".dyn-in input").first();

/** A point on the canvas, as a fraction of its box. */
export async function canvasPoint(page: Page, fx: number, fy: number) {
  const b = (await importCanvas(page).boundingBox())!;
  return { x: b.x + b.width * fx, y: b.y + b.height * fy };
}

export async function clickCanvas(page: Page, fx: number, fy: number) {
  const p = await canvasPoint(page, fx, fy);
  await page.mouse.click(p.x, p.y);
}

/** Lines drawn on the canvas now (a rough count of drawn elements, to see that something happened). */
export const drawnCount = (page: Page) => importCanvas(page).locator("line, path, circle, polyline").count();

// ---------------------------------------------------------------- jobs

/** A job of the demo, from Home (e.g. "26-0398 Supports"). */
export async function openJob(page: Page, name = "26-0398 Supports") {
  await home(page);
  await page.getByText(name).first().click();
  await page.waitForTimeout(800);
}

/** A job section button: Work parts, Automatic nest, Manual nest, Process, Report. */
export const section = (page: Page, name: RegExp) => page.getByRole("button", { name }).first();

/** Manual nest with an empty S235 8 mm sheet added (the demo job's material). */
export async function manualWithSheet(page: Page, material = "S235", thickness = "8") {
  await openJob(page);
  await section(page, /^manual nest/i).click();
  await page.getByRole("button", { name: /^add sheet/i }).first().click();
  await page.getByLabel("Material", { exact: true }).fill(material);
  await page.getByLabel("Thickness in mm", { exact: true }).fill(thickness);
  await page.locator("button.btn-save", { hasText: /add sheet/i }).click();
  await expect(sheet(page)).toBeVisible();
}

export const sheet = (page: Page, n = 1) => page.locator(`svg[aria-label="Sheet ${n}"]`);

/** Parts placed on a sheet now. */
export const placed = (page: Page, n = 1) => sheet(page, n).locator(".mn-part").count();

/** The ids the part tiles of Manual nest put into a drag. */
export async function partIds(page: Page): Promise<string[]> {
  return page.evaluate(() => [...document.querySelectorAll(".mn-tile")].map((t) => {
    const dt = new DataTransfer();
    t.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt }));
    const id = dt.getData("text/gnezdo-part");
    t.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: dt }));
    return id;
  }));
}

/** Drops a part (its tile's id) on a sheet at a fraction of the sheet's box (outside 0..1 too: off the sheet). */
export async function dropPart(page: Page, id: string, fx: number, fy: number, n = 1) {
  const b = (await sheet(page, n).boundingBox())!;
  await page.evaluate(({ id, x, y, n }) => {
    const svg = document.querySelector(`svg[aria-label="Sheet ${n}"]`)!;
    const target = svg.parentElement!;
    const dt = new DataTransfer();
    dt.setData("text/gnezdo-part", id);
    target.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
    target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
  }, { id, x: b.x + b.width * fx, y: b.y + b.height * fy, n });
  await page.waitForTimeout(200);
}

/** A grid of drops filling the sheet (as many as the part's quantity allows). */
export async function fillGrid(page: Page, id: string, cols: number, rows: number) {
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) await dropPart(page, id, (c + 0.5) / cols, (r + 0.5) / rows);
}

/** A rubber-band selection over the whole sheet. */
export async function selectAllOnSheet(page: Page, n = 1) {
  const b = (await sheet(page, n).boundingBox())!;
  // 2 px from the corner is the stage's rounded corner, not the sheet, so no window began.
  await page.mouse.move(b.x + 10, b.y + b.height - 10);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 10, b.y + 10, { steps: 6 });
  await page.mouse.up();
}

/** Auto cut of the sheet shown, through the standard Sheet pie (X → 2 → S). */
export async function autoCutSheet(page: Page) {
  const b = (await sheet(page).boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.keyboard.press("x");
  await page.keyboard.press("2");
  await page.keyboard.press("s");
  await waitToast(page, /contours|Auto cut/i, 20000);
}

// ---------------------------------------------------------------- browser storage

/** Every key the app keeps in the browser. */
export const storageKeys = (page: Page) => page.evaluate(() => Object.keys(localStorage));

/** Mouse button 4 or 5 (Back / Forward), which Playwright cannot press: as the browser sends them. */
export async function sideButton(page: Page, which: 4 | 5, x = 800, y = 450) {
  await page.evaluate(({ b, x, y }) => {
    for (const type of ["mousedown", "mouseup", "auxclick"]) window.dispatchEvent(new MouseEvent(type, { button: b, bubbles: true, cancelable: true, clientX: x, clientY: y }));
  }, { b: which === 4 ? 3 : 4, x, y });
}

/** A reproducible random number generator (a monkey test prints its seed to run it again). */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1_000_000) / 1_000_000; };
}

/** Time of an action until the browser has drawn the next frame [ms]. */
export async function frameTime(page: Page, action: () => Promise<void>): Promise<number> {
  const t0 = await page.evaluate(() => performance.now());
  await action();
  return page.evaluate((t0) => new Promise<number>((r) => requestAnimationFrame(() => setTimeout(() => r(performance.now() - t0), 0))), t0);
}
