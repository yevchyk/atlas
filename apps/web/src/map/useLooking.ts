import type { Map as MapLibreMap } from "maplibre-gl";
import { type RefObject, useEffect } from "react";

/** So long the city stays clear after the finger has let it go, milliseconds. */
const CLEAR_MS = 1_100;

/**
 * While a finger moves the map, the plates over it step aside (`data-looking` on the page): the whole city is in
 * sight. They come back when it stands still.
 */
export function useLooking(map: MapLibreMap | null, page: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (!map) return;
    let back: ReturnType<typeof setTimeout> | undefined;
    // Only what a hand does: the map also moves by itself, to follow the walker or to show a place.
    const away = (event: { originalEvent?: unknown }) => {
      if (!event.originalEvent) return;
      clearTimeout(back);
      page.current?.setAttribute("data-looking", "");
    };
    const rest = () => {
      if (!page.current?.hasAttribute("data-looking")) return;
      clearTimeout(back);
      back = setTimeout(() => page.current?.removeAttribute("data-looking"), CLEAR_MS);
    };
    for (const by of ["dragstart", "zoomstart", "rotatestart"] as const) map.on(by, away);
    map.on("moveend", rest);
    return () => {
      clearTimeout(back);
      for (const by of ["dragstart", "zoomstart", "rotatestart"] as const) map.off(by, away);
      map.off("moveend", rest);
    };
  }, [map, page]);
}
