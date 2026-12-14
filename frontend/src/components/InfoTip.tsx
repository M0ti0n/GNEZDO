import type { ReactNode } from "react";

/** A small "i": its explanation shows while the mouse is over it (or it has the keyboard focus). */
export function InfoTip({ children, label = "More information" }: { children: ReactNode; label?: string }) {
  return (
    <span className="info-tip" tabIndex={0} role="note" aria-label={label}>
      <span aria-hidden="true">i</span>
      <span className="info-tip-pop" role="tooltip">{children}</span>
    </span>
  );
}
