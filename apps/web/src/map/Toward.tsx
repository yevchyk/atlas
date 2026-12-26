import type { Map as MapLibreMap } from "maplibre-gl";
import { type RefObject, useEffect } from "react";
import "./toward.css";

/** A little arrow before the metres: which way to go. It turns together with the map. */
export function Toward({ by }: { by: number }) {
  return (
    <svg
      className="to-way"
      style={{ "--by": `${by.toFixed(2)}rad` } as React.CSSProperties}
      viewBox="0 0 16 16"
      aria-hidden="true"
    >
      <path d="M8 1 L14 15 L8 11.4 L2 15 Z" />
    </svg>
  );
}

/** Tells the arrows on the page how the map has been turned. */
export function useTurned(map: MapLibreMap | null, page: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (!map) return;
    const turn = () => page.current?.style.setProperty("--turned", `${-map.getBearing()}deg`);
    turn();
    map.on("rotate", turn);
    return () => {
      map.off("rotate", turn);
    };
  }, [map, page]);
}
