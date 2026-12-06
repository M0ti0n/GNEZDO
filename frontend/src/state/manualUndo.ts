// Manual nest keeps its own undo history (one sheet's placements). The Undo / Redo buttons of the top bar
// work on it too while Manual nest is open: it registers here, and the bar asks.

export interface ManualUndo { undo: () => void; redo: () => void; canUndo: () => boolean; canRedo: () => boolean }

let current: ManualUndo | null = null;
const subs = new Set<() => void>();

export const manualUndo = {
  /** Manual nest open (editing): its history; null when it closes (only the one registered). */
  set(u: ManualUndo | null, was?: ManualUndo | null) {
    if (u === null && was !== undefined && current !== was) return;
    current = u;
    subs.forEach((f) => f());
  },
  get: (): ManualUndo | null => current,
  /** the history changed: the bar looks again */
  changed() { subs.forEach((f) => f()); },
  subscribe(f: () => void): () => void { subs.add(f); return () => { subs.delete(f); }; },
};
