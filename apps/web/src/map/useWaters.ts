import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useState } from "react";
import { readWaters, type Water } from "./water";

/** Rivers and lakes of the streets the phone has loaded, read again when the map has come to rest. */
export function useWaters(map: MapLibreMap | null): readonly Water[] {
  const [waters, setWaters] = useState<readonly Water[]>([]);
  useEffect(() => {
    if (!map) return;
    const read = () => {
      const seen = readWaters(map);
      // A new list measures every way anew: only when there is something new in it.
      setWaters((old) => (seen.length === old.length ? old : seen));
    };
    map.on("idle", read);
    return () => {
      map.off("idle", read);
    };
  }, [map]);
  return waters;
}
