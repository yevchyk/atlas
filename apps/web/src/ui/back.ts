import { useEffect, useRef } from "react";

/**
 * "Back" of the phone closes what lies over the page and leaves the page where it was. All open panels share one
 * extra entry in the history: it appears with the first panel and goes away with the last one.
 */
const open: Array<{ close: () => void }> = [];
let ours = false;
let waiting = false;

const onOurs = () => Boolean((history.state as { over?: boolean } | null)?.over);

/** Panels come and go in pairs (one closes, the next opens), so the history is looked at once all of it is over. */
function settle() {
  if (waiting) return;
  waiting = true;
  setTimeout(() => {
    waiting = false;
    if (open.length > 0 && !ours) {
      history.pushState({ over: true }, "");
      ours = true;
    } else if (open.length === 0 && ours) {
      ours = false;
      // A link inside the panel has already led away: there is nothing to take back.
      if (onOurs()) history.back();
    }
  }, 0);
}

function onPop() {
  if (onOurs()) {
    // Came upon an entry of a panel that is long closed.
    if (open.length === 0) history.back();
    return;
  }
  if (!ours) return;
  ours = false;
  open.at(-1)?.close();
  settle();
}

/** While the caller is on the screen, "back" calls `close` instead of leaving the page. */
export function useBack(close: () => void): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (open.length === 0) window.addEventListener("popstate", onPop);
    const me = { close: () => latest.current() };
    open.push(me);
    settle();
    return () => {
      open.splice(open.indexOf(me), 1);
      settle();
    };
  }, []);
}

/** Escape closes a panel that is not a dialog, as long as no dialog lies over it. */
export function useEscape(close: () => void): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) latest.current();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
}
