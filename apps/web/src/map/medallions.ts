import type { LatLng } from "@atlas/shared";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { placeOf } from "../ui/art";
import type { Around } from "./around";
import { RATIO } from "./images";
import { MARK_SIDE, type Mark, markName } from "./marks";

/** All that is around the player, over the houses of the map. */
const SOURCE = "around";
const sizes = [12, 0.4, 14.5, 0.62, 15.6, 0.8, 18, 1.3] as const;
export const markSize = ["interpolate", ["linear"], ["zoom"], ...sizes] as const;
/** The same, times the size of a thing of its own. */
const ownSize = [
  "interpolate",
  ["linear"],
  ["zoom"],
  ...sizes.map((n, i) => (i % 2 === 0 ? n : ["*", n, ["get", "size"]])),
];

/** Until a den or a castle is painted, the one who lives there looks out of the ring. */
function markOfAround(a: Around): Mark {
  if (a.kind === "castle") {
    const place = a.mine ? "castle" : "castle-foe";
    const stand = "building" in a.picture ? a.picture.building : place;
    return { place: placeOf(place) ? place : stand, tone: a.mine ? "own" : "calm" };
  }
  // What can be taken now stands in the light, the rest waits in the shade. An own outpost is never dim.
  const light = a.open ? "lit" : a.mine ? undefined : "dim";
  if (a.kind === "wonder") return { place: "wonder", tone: "own", light: a.open ? "lit" : undefined };
  if (a.spot) {
    const tone = a.kind === "outpost" ? "own" : "calm";
    return { place: a.spot.object, seal: a.spot.level > 1 ? a.mark : undefined, tone, light };
  }
  const face = "card" in a.picture ? a.picture.card : undefined;
  if (a.beast) return { place: "beast", face, seal: "★", tone: "foe" };
  if (a.kind === "lair")
    return { place: "lair", face: placeOf("lair") ? undefined : face, seal: a.mark, tone: "foe", light };
  return { place: "camp", face, seal: a.mark, tone: "calm", light };
}

/** Mines and mills are the background of the walk, smaller than the rest. What can be taken now is larger. */
function sizeOf(a: Around): number {
  if (a.beast) return 1.5;
  if (a.kind === "castle") return 1;
  const own = a.kind === "place" ? 0.72 : a.kind === "chest" ? 0.86 : 0.96;
  return a.open ? own * 1.2 : own;
}

/** How high a sign stands over its place, pixels of the page. */
export function signHeight(zoom: number, a: Around): number {
  let k: number = zoom < sizes[0] ? sizes[1] : (sizes[sizes.length - 1] ?? 1);
  for (let i = 0; i + 3 < sizes.length; i += 2) {
    const [z0, s0, z1, s1] = sizes.slice(i, i + 4) as [number, number, number, number];
    if (zoom >= z0 && zoom < z1) k = s0 + ((s1 - s0) * (zoom - z0)) / (z1 - z0);
  }
  return (MARK_SIDE / RATIO) * k * sizeOf(a);
}

const WAY = "around-way";
const nowhere = { type: "FeatureCollection" as const, features: [] };

/** Draws the way from the player to the chosen place; no place, no way. */
export function setWay(map: MapLibreMap, from: LatLng | null, to: LatLng | null): void {
  const line = from && to && [from, to].map((p) => [p.lng, p.lat]);
  (map.getSource(WAY) as GeoJSONSource | undefined)?.setData(
    line ? { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: line } } : nowhere,
  );
}

/** At the sides of the map stand the signs of what is beyond it: a place is shown between them, pixels. */
const SIDE = 92;

/** Moves the map only when the place is not in sight already. */
export function reveal(map: MapLibreMap, from: LatLng, to: LatLng): void {
  const { x, y } = map.project([to.lng, to.lat]);
  const { clientWidth, clientHeight } = map.getContainer();
  const { top = 0, bottom = 0 } = map.getPadding();
  const seen = x > SIDE / 2 && x < clientWidth - SIDE / 2 && y > top + 44 && y < clientHeight - bottom;
  if (!seen) showBoth(map, from, to);
}

/** Both ends of the way on the free part of the screen. */
export function showBoth(map: MapLibreMap, a: LatLng, b: LatLng): void {
  const [west, east] = [Math.min(a.lng, b.lng), Math.max(a.lng, b.lng)];
  const [south, north] = [Math.min(a.lat, b.lat), Math.max(a.lat, b.lat)];
  const padding = { top: 56, right: SIDE, bottom: 56, left: SIDE };
  map.fitBounds([west, south, east, north], { padding, maxZoom: 16.4, pitch: map.getPitch(), duration: 900 });
}

export function addWay(map: MapLibreMap): void {
  map.addSource(WAY, { type: "geojson", data: nowhere });
  map.addLayer({
    id: WAY,
    type: "line",
    source: WAY,
    layout: { "line-cap": "round" },
    paint: { "line-color": "#ffd98a", "line-width": 5, "line-dasharray": [0.1, 2.2], "line-opacity": 0.95 },
  });
}

export function addMedallions(map: MapLibreMap, onPick: (key: string) => void): void {
  addWay(map);
  map.addSource(SOURCE, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: SOURCE,
    type: "symbol",
    source: SOURCE,
    layout: {
      "icon-image": ["get", "icon"],
      "icon-allow-overlap": true,
      "icon-anchor": "bottom",
      "icon-size": ownSize as never,
      "symbol-sort-key": ["get", "order"],
    },
  });
  map.on("click", SOURCE, (event) => {
    const key = event.features?.[0]?.properties.key as string | undefined;
    if (key) onPick(key);
  });
}

/** `picked`: the one a player looks at stands out. */
export function setMedallions(map: MapLibreMap, list: readonly Around[], picked: string | null): void {
  (map.getSource(SOURCE) as GeoJSONSource | undefined)?.setData({
    type: "FeatureCollection",
    features: list.map((a, i) => ({
      type: "Feature",
      properties: {
        key: a.key,
        icon: markName(markOfAround(a)),
        size: sizeOf(a) * (a.key === picked ? 1.24 : 1),
        order: a.key === picked ? 1 : a.kind === "place" ? -1000 - i : -i,
      },
      geometry: { type: "Point", coordinates: [a.at.lng, a.at.lat] },
    })),
  });
}
