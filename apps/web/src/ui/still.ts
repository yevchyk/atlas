import { useEffect } from "react";

const usual = "width=device-width, initial-scale=1, viewport-fit=cover";
let still = 0;

function apply(): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (meta) meta.content = still > 0 ? `${usual}, maximum-scale=1, user-scalable=no` : usual;
}
const stop = (e: Event) => e.preventDefault();

/**
 * For screens where two fingers mean the camera: the page itself must not grow under them, and if it has grown
 * before, it comes back. Pages with text to read keep the zoom of the browser.
 */
export function usePageStill(): void {
  useEffect(() => {
    still += 1;
    apply();
    // Safari does not listen to the words above, only to this.
    if (still === 1) document.addEventListener("gesturestart", stop, { passive: false });
    return () => {
      still -= 1;
      apply();
      if (still === 0) document.removeEventListener("gesturestart", stop);
    };
  }, []);
}
