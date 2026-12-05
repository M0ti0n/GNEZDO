import { useEffect, useRef, useState } from "react";
import { demoMode } from "../api/api";
import { desktop } from "../api/desktop";

// GNEZDO not answering: a call failed ("Failed to fetch"), or the window came back after a while and the
// server is not there. A band at the top says so and what to do, and keeps asking every 5 s; when GNEZDO
// answers again the band says so for a moment and goes (the page carries on: nothing is lost in it).

/** Does GNEZDO answer (its health, 4 s at most)? */
async function answers(): Promise<boolean> {
  const stop = new AbortController();
  const t = window.setTimeout(() => stop.abort(), 4000);
  try {
    const r = await fetch("/api/health", { headers: { Accept: "application/json" }, cache: "no-store", signal: stop.signal });
    return r.ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(t);
  }
}

export function ConnectionBanner() {
  const [state, setState] = useState<"down" | "back" | null>(null);
  const down = useRef(false);
  const checking = useRef(false);

  useEffect(() => {
    if (demoMode) return;
    let poll = 0, hideBack = 0;
    const check = async () => {
      if (checking.current) return;
      checking.current = true;
      const ok = await answers();
      checking.current = false;
      if (!ok && !down.current) {
        down.current = true;
        setState("down");
        window.clearTimeout(hideBack);
        poll = window.setInterval(() => void check(), 5000);
      } else if (ok && down.current) {
        down.current = false;
        window.clearInterval(poll);
        setState("back");
        hideBack = window.setTimeout(() => setState(null), 6000);
      }
    };
    // a call that did not reach GNEZDO; the window looked at again (after the night, the PC asleep)
    const unreached = () => void check();
    const shown = () => { if (document.visibilityState === "visible") void check(); };
    window.addEventListener("gnezdo:unreached", unreached);
    document.addEventListener("visibilitychange", shown);
    window.addEventListener("online", unreached);
    return () => {
      window.removeEventListener("gnezdo:unreached", unreached);
      document.removeEventListener("visibilitychange", shown);
      window.removeEventListener("online", unreached);
      window.clearInterval(poll); window.clearTimeout(hideBack);
    };
  }, []);

  if (!state) return null;
  if (state === "back") return <div className="conn-band is-back" role="status">GNEZDO answers again. Carry on where you were.</div>;
  return (
    <div className="conn-band" role="alert">
      <b>GNEZDO is not answering.</b>{" "}
      {desktop.on
        ? "It has stopped. Start GNEZDO again (its icon): when it is back, this window connects again by itself with your work as it is (close the new window it opens)."
        : "The server cannot be reached (it is restarting, or the network is down). This page tries again every few seconds and keeps your work."}
      {" "}Until then, nothing can be saved.
    </div>
  );
}
