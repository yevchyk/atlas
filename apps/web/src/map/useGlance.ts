import type { LatLng } from "@atlas/shared";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useCallback, useEffect, useRef, useState } from "react";
import { reveal, showBoth } from "./medallions";

/** So long the whole way stays in sight for somebody who is already walking it, milliseconds. */
const GLANCE_MS = 5_000;

/**
 * A look at a whole way from above is only a look: once the player walks, the streets come as close as they were.
 * A finger that has moved the map since then knows better.
 */
export function useGlance(map: MapLibreMap | null, here: LatLng | null, walks: boolean) {
  const close = useRef<number | null>(null);
  const [looks, setLooks] = useState(0);
  const [seen, setSeen] = useState(false);
  const look = useCallback(
    (from: LatLng, to: LatLng, only: "always" | "unseen" = "always") => {
      if (!map) return;
      const before = map.getZoom();
      if (only === "always") showBoth(map, from, to);
      else if (!reveal(map, from, to)) return;
      close.current ??= before;
      setLooks((n) => n + 1);
    },
    [map],
  );
  useEffect(() => {
    if (!map) return;
    const own = (event: { originalEvent?: unknown }) => {
      if (event.originalEvent) close.current = null;
    };
    for (const by of ["zoomstart", "dragstart"] as const) map.on(by, own);
    return () => {
      for (const by of ["zoomstart", "dragstart"] as const) map.off(by, own);
    };
  }, [map]);
  useEffect(() => {
    setSeen(false);
    if (!walks || looks === 0) return;
    const timer = setTimeout(() => setSeen(true), GLANCE_MS);
    return () => clearTimeout(timer);
  }, [walks, looks]);
  // The map goes after the walker with every fix, and would stop any other flight: the way back goes along with it.
  useEffect(() => {
    const zoom = close.current;
    if (!map || !here || !seen || zoom === null) return;
    if (Math.abs(map.getZoom() - zoom) < 0.02) close.current = null;
    else map.easeTo({ center: [here.lng, here.lat], zoom, duration: 900 });
  }, [map, here, seen]);
  return look;
}
