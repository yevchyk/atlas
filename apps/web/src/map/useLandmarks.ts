import { distanceMeters, type LatLng, type PlayerNation } from "@atlas/shared";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Lost } from "./guards";
import {
  getStamps,
  joined,
  type Landmark,
  onLandmark,
  reached,
  readLandmarks,
  type Stamp,
  sealSize,
  setLandmarks,
  stamp,
  underFinger,
  wordsOn,
} from "./landmarks";
import { useGuards } from "./useGuards";
import { useNames } from "./useNames";

/** A stamp that has just been pressed. */
export interface Pressed {
  place: Landmark;
  stamps: readonly Stamp[];
  /** By a finger; otherwise it has come by itself. */
  touched: boolean;
  /** So many more in the circle wait for a finger. */
  left: number;
}

/** The marker of the player covers what is so close, metres. */
const UNDER = 35;

/**
 * Sights around the player and the stamps they have. Of the sights that come into the circle the greatest one gives
 * its stamp by itself, the rest glow and wait for a touch: a square full of them is a square full of stories. Before
 * the first battle (`ready` is false) nothing comes by itself, and guards are shown to those who have a `side`.
 */
export function useLandmarks(
  map: MapLibreMap | null,
  here: LatLng | null,
  ready: boolean,
  onStamp: (pressed: Pressed) => void,
  side: PlayerNation | null,
  /** Grows with every report the server has taken. */
  reports: number,
  onLost: (lost: readonly Lost[]) => void,
) {
  const [list, setList] = useState<readonly Landmark[]>([]);
  const [stamps, setStamps] = useState(getStamps);
  const [goal, setGoal] = useState<Landmark | null>(null);
  /** Those that were in the circle a moment ago. */
  const around = useRef<ReadonlySet<string>>(new Set());

  // The phone knows only the streets it has loaded; whatever it once saw stays while the map is open.
  useEffect(() => {
    if (!map) return;
    const read = () => {
      const seen = readLandmarks(map);
      setList((old) => joined(old, seen));
    };
    map.on("idle", read);
    return () => {
      map.off("idle", read);
    };
  }, [map]);

  const guards = useGuards(list, ready ? side : null, reports, onLost);
  const near = useMemo(() => (here ? reached(list, here, stamps) : []), [list, here, stamps]);
  useEffect(() => {
    if (!map) return;
    const waiting = new Set(near.map((l) => l.id));
    return onLandmark(map, (ids) =>
      setGoal((now) => {
        const next = underFinger(ids, waiting, now?.id ?? null);
        return list.find((l) => l.id === next) ?? null;
      }),
    );
  }, [map, list, near]);
  useEffect(() => {
    const wanted = near.find((l) => l.id === goal?.id);
    const place = wanted ?? (ready ? near.find((l) => !around.current.has(l.id)) : undefined);
    if (ready) around.current = new Set(near.map((l) => l.id));
    if (!place) return;
    const more = stamp([place]);
    setStamps(more);
    if (wanted) setGoal(null);
    onStamp({ place, stamps: more, touched: wanted !== undefined, left: near.length - 1 });
  }, [ready, near, goal, onStamp]);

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

  // The closest one says what it is, unless the player stands on the words; the rest are found out by a touch.
  const named = goal?.id ?? (next && next.metres > UNDER ? next.place.id : null);
  // The same sights in the circle after a step paint nothing anew.
  const glowing = near.map((l) => l.id).join("\n");
  useEffect(() => {
    if (map) setLandmarks(map, list, stamps, named, new Set(glowing.split("\n")), guards.codes);
  }, [map, list, stamps, named, glowing, guards.codes]);

  const signs = useMemo(() => wordsOn(list, named), [list, named]);
  const sealOf = useCallback(
    (id: string) => {
      const l = list.find((x) => x.id === id);
      const shown = id === named || glowing.split("\n").includes(id);
      return { size: l ? sealSize(l, shown) : 1, guarded: guards.codes.has(id) };
    },
    [list, named, glowing, guards.codes],
  );
  /** The words of the circle go to its upper half: names of sights lie on the lower one. */
  const motto = useNames(map, here, signs, sealOf);
  return { list, stamps, next, goal, setGoal, guards, motto };
}
