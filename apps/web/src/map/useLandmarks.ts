import { distanceMeters, type LatLng } from "@atlas/shared";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useMemo, useState } from "react";
import { getStamps, type Landmark, onLandmark, reached, readLandmarks, setLandmarks, stamp } from "./landmarks";

/** Sights around the player, the stamps they have, and the sight they have just come to. */
export function useLandmarks(map: MapLibreMap | null, here: LatLng | null, ready: boolean) {
  const [list, setList] = useState<readonly Landmark[]>([]);
  const [stamps, setStamps] = useState(getStamps);
  const [fresh, setFresh] = useState<Landmark | null>(null);
  const [goal, setGoal] = useState<Landmark | null>(null);

  // The phone knows only the streets it has loaded; whatever it once saw stays while the map is open.
  useEffect(() => {
    if (!map) return;
    const read = () => {
      const seen = readLandmarks(map);
      setList((old) => {
        const known = new Set(old.map((l) => l.id));
        const more = seen.filter((l) => !known.has(l.id));
        return more.length === 0 ? old : [...old, ...more];
      });
    };
    map.on("idle", read);
    return () => {
      map.off("idle", read);
    };
  }, [map]);

  useEffect(() => {
    if (map) return onLandmark(map, (id) => setGoal(list.find((l) => l.id === id) ?? null));
  }, [map, list]);

  // One at a time: the next one waits until this page is turned.
  useEffect(() => {
    if (!ready || !here || fresh) return;
    const place = reached(list, here, stamps);
    if (!place) return;
    setStamps(stamp(place));
    setFresh(place);
    setGoal((now) => (now?.id === place.id ? null : now));
  }, [ready, here, list, stamps, fresh]);

  /** The closest sight that is not in the diary yet. */
  const next = useMemo(() => {
    if (!here) return null;
    const have = new Set(stamps.map((s) => s.id));
    const away = list
      .filter((l) => !have.has(l.id))
      .map((place) => ({ place, metres: distanceMeters(here, place.at) }))
      .sort((a, b) => a.metres - b.metres);
    return away[0] ?? null;
  }, [here, list, stamps]);

  // The closest one says what it is; the rest are found out by a touch.
  const named = goal?.id ?? next?.place.id ?? null;
  useEffect(() => {
    if (map) setLandmarks(map, list, stamps, named);
  }, [map, list, stamps, named]);

  return { list, stamps, fresh, next, goal, setGoal, close: () => setFresh(null) };
}
