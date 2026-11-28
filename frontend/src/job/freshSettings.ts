// The shared settings (machines, stock, import and nesting rules) are read when the page opens and then
// kept: an admin's change on another computer was not seen until the page was reloaded, so one job gave
// other E codes, tech program or leads depending on which computer posted it and since when (QA R2-04).
// The page now reads again what changed on the server every minute and when its window comes back, and
// Auto cut and Post process ask for it first and use the machines as they are now.

import { api } from "../api/api";
import type { MachineList } from "./machine";

let refresher: (() => Promise<MachineList | null>) | null = null;

/** The page's way of reading again what changed (App sets it). */
export const setSharedRefresher = (f: (() => Promise<MachineList | null>) | null) => { refresher = f; };

/** The shared settings read again where the server has a newer version: the machines as they are now
 *  (null: no server, or not reached: the page's own). */
export const refreshShared = (): Promise<MachineList | null> => (refresher ? refresher().catch(() => null) : Promise.resolve(null));

/** This page's build (the commit; Settings → About); built by hand: none. */
const PAGE_BUILD = import.meta.env.VITE_BUILD_SHA?.trim() || "";

/**
 * The server is another build than this page (GNEZDO was updated since the page was opened): what to say;
 * null: the same, or not known. Auto cut and Post process stop on it: the page's own code makes the cut path
 * and the program, so an old page would post other G-code than everyone else (QA R3-05).
 */
export async function outdatedPage(): Promise<string | null> {
  if (!PAGE_BUILD) return null;
  let b = "";
  try { b = await api.serverBuild(); } catch { return null; }
  if (!b || b.startsWith(PAGE_BUILD) || PAGE_BUILD.startsWith(b)) return null;
  return `GNEZDO on the server was updated (build ${b}; this page is ${PAGE_BUILD}). Save the job, then reload the page (F5): the cut path and the program must be made by the new version`;
}
