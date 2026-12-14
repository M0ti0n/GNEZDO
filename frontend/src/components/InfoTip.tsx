import type { ReactNode } from "react";

/** A small "i": its explanation shows while the mouse is over it (or it has the keyboard focus). */
export function InfoTip({ children, label = "More information", align = "center" }: {
  children: ReactNode; label?: string;
  /** where the tip opens: centered under the "i", or from its left edge (near the left of a narrow panel) */
  align?: "center" | "start";
}) {
  return (
    <span className={`info-tip${align === "start" ? " info-tip-start" : ""}`} tabIndex={0} role="note" aria-label={label}>
      <span aria-hidden="true">i</span>
      <span className="info-tip-pop" role="tooltip">{children}</span>
    </span>
  );
}
