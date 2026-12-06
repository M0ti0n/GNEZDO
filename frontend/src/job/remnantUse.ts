import { api, type SavedRemnant } from "../api/api";
import type { NestedSheet } from "./nest";
import type { StockSheet } from "./stock";

// A remnant taken as a sheet is reserved while it is in a job's stock (the server lists those jobs with it)
// and used when its sheet is marked as cut (Jobs → Cut by sheet): one piece a cut (the sheet's cut number),
// recorded with the job and sheet, so Not cut gives it back. At no pieces left it is used up: kept for its
// record, not offered any more.

/** The saved remnant a nested sheet is cut from (its stock sheet's), or null. */
export const sheetRemnant = (sh: NestedSheet, stock: StockSheet[]): string | null =>
  stock.find((s) => s.id === sh.sheetId)?.remnant ?? null;

/** Sheets of a saved job marked as cut (or not cut again): their remnants' pieces taken (or given back).
 *  The remnants changed. */
export async function remnantsCut(job: { id: string; name: string }, sheets: { sheet: number; remnant: string; pieces: number }[], cut: boolean): Promise<string[]> {
  if (!sheets.length) return [];
  const all = await api.remnants();
  const changed = new Map<string, SavedRemnant>();
  const now = new Date().toISOString();
  for (const { sheet, remnant, pieces } of sheets) {
    const r = changed.get(remnant) ?? all.find((x) => x.name === remnant);
    if (!r) continue;
    const used = r.used ?? [];
    const mine = used.filter((u) => u.jobId === job.id && u.sheet === sheet);
    if (cut && !mine.length) {
      const n = Math.max(1, pieces);
      changed.set(remnant, { ...r, qty: Math.max(0, (r.qty ?? 1) - n), used: [...used, ...Array.from({ length: n }, () => ({ jobId: job.id, job: job.name, sheet, at: now }))] });
    } else if (!cut && mine.length) {
      changed.set(remnant, { ...r, qty: (r.qty ?? 1) + mine.length, used: used.filter((u) => !(u.jobId === job.id && u.sheet === sheet)) });
    }
  }
  if (changed.size) await api.saveRemnants([...changed.values()]);
  return [...changed.keys()];
}
