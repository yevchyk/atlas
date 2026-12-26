import type { LatLng } from "@atlas/shared";
import type { MapGeoJSONFeature, Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useState } from "react";
import { SEALS, waxBox } from "./landmarks";
import { SIGNS, signSide } from "./medallions";
import { boardSize } from "./nameBoard";
import { layNames, type NameSign, type Taken } from "./names";
import { type Half, mottoHalf } from "./reach";

/** What lies over the city on the page of the map and stays there. */
const OVER = [
  ".ui-wallet",
  ".gh-row > *",
  ".gh-home[data-away]",
  ".gh-book",
  ".map-recenter",
  ".maplibregl-ctrl-attrib",
  ".maplibregl-marker:not(.player-ground)",
].join(",");
/** From the edge of the screen, pixels. */
const EDGE = 6;
/** A name may lie over the seal of a small neighbour, if there is no better place. */
const SEAL = 0.4;
/** The rims of round things on the map are painted past their boxes, and the pin of the player has a point, pixels. */
const RIM = 5;
const POINT = 18;

function whatIsThere(map: MapLibreMap, page: Element, frame: DOMRect): Array<Taken & { id?: string }> {
  const over = [...page.querySelectorAll(OVER)].map((e) => {
    const box = e.getBoundingClientRect();
    const rim = e.classList.contains("maplibregl-marker") ? RIM : 0;
    const [x, y] = [frame.left, frame.top];
    return {
      left: box.left - x - rim,
      top: box.top - y - rim,
      right: box.right - x + rim,
      bottom: box.bottom - y + (e.classList.contains("player-marker") ? POINT : rim),
    };
  });
  const seen = (layers: readonly string[]) => {
    const there = layers.filter((id) => map.getLayer(id));
    return there.length > 0 ? map.queryRenderedFeatures({ layers: there }) : [];
  };
  const at = (f: MapGeoJSONFeature) =>
    map.project((f.geometry as unknown as { coordinates: [number, number] }).coordinates);
  const signs = seen([SIGNS]).map((f) => {
    const { x, y } = at(f);
    const side = signSide(map.getZoom(), f.properties.size as number);
    return { left: x - side * 0.44, top: y - side * 0.84, right: x + side * 0.44, bottom: y };
  });
  const seals = seen(SEALS).map((f) => {
    const { x, y } = at(f);
    const { head, foot } = waxBox(map.getZoom(), f.properties.size as number, false);
    const half = (head - foot) / 2;
    return { left: x - half, top: y - head, right: x + half, bottom: y - foot, weight: SEAL, id: f.properties.id };
  });
  return [...over, ...signs, ...seals];
}

/**
 * Hangs the names of the sights where they can be read: anew every time the map comes to rest. Tells which half of
 * the circle they leave to its words.
 */
export function useNames(
  map: MapLibreMap | null,
  here: LatLng | null,
  signs: readonly NameSign[],
  /** How large the seal of a sight is and whether somebody stands guard there. */
  sealOf: (id: string) => { size: number; guarded: boolean },
): Half | null {
  const [half, setHalf] = useState<Half | null>("low");
  useEffect(() => {
    if (!map) return;
    const lay = () => {
      const page = map.getContainer().closest(".gh");
      if (!page || !map.isStyleLoaded()) return;
      const frame = map.getContainer().getBoundingClientRect();
      const low = page.querySelector(".gh-bottom")?.getBoundingClientRect().top ?? frame.bottom;
      const room = { left: EDGE, top: EDGE, right: frame.width - EDGE, bottom: low - frame.top - EDGE };
      const wax = (id: string) => {
        const { size, guarded } = sealOf(id);
        return waxBox(map.getZoom(), size, guarded);
      };
      const ground = layNames(map, signs, room, whatIsThere(map, page, frame), wax, boardSize);
      setHalf(here ? mottoHalf(here, ground) : "low");
    };
    lay();
    for (const when of ["moveend", "idle", "resize"] as const) map.on(when, lay);
    return () => {
      for (const when of ["moveend", "idle", "resize"] as const) map.off(when, lay);
    };
  }, [map, here, signs, sealOf]);
  return half;
}
