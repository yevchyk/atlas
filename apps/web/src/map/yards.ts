import type { YardOnMap } from "@atlas/battle/field";
import type { PublicCastleView } from "@atlas/shared";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";

/** The yards around castles, on the streets of the city: everybody sees how wide one is, the owner sees their walls. */

const YARDS = "yards";
const FORT = "yards-fort";
const CLOSE = 14.5;
const nothing = { type: "FeatureCollection" as const, features: [] };
/** Metres of the ground as pixels of the page, closer and closer. */
const wide = (metres: number, least: number) =>
  ["interpolate", ["exponential", 2], ["zoom"], CLOSE, least, 20, Math.max(least, metres * 10)] as never;
const byOwner = (own: string, other: string) => ["case", ["get", "mine"], own, other] as never;

export function addYards(map: MapLibreMap): void {
  map.addSource(YARDS, { type: "geojson", data: nothing });
  map.addSource(FORT, { type: "geojson", data: nothing });
  const layer = { source: YARDS, minzoom: CLOSE } as const;
  map.addLayer({
    ...layer,
    id: YARDS,
    type: "fill",
    paint: { "fill-color": byOwner("#ffd98a", "#ff9980"), "fill-opacity": 0.16 },
  });
  map.addLayer({
    ...layer,
    id: `${YARDS}-border`,
    type: "line",
    paint: { "line-color": byOwner("#ffd98a", "#ff9980"), "line-width": 2.5, "line-dasharray": [2, 1.4] },
  });
  map.addLayer({
    id: `${FORT}-walls`,
    type: "line",
    source: FORT,
    minzoom: CLOSE,
    filter: ["==", ["geometry-type"], "LineString"],
    layout: { "line-cap": "round" },
    paint: {
      "line-color": ["match", ["get", "kind"], "moat", "#4f7f96", "gate", "#ffd98a", "#6e4a2a"] as never,
      "line-width": wide(1.6, 3),
    },
  });
  map.addLayer({
    id: `${FORT}-towers`,
    type: "circle",
    source: FORT,
    minzoom: CLOSE,
    filter: ["==", ["geometry-type"], "Point"],
    paint: {
      "circle-color": ["match", ["get", "kind"], "trap", "#a94a35", "#6e4a2a"] as never,
      "circle-radius": wide(2, 3.5),
      "circle-stroke-color": "#ffd98a",
      "circle-stroke-width": 1.5,
    },
  });
}

/** `own`: what stands in the yard of the player, when they have one. */
export function setYards(map: MapLibreMap, castles: readonly PublicCastleView[], own: YardOnMap | null): void {
  (map.getSource(YARDS) as GeoJSONSource | undefined)?.setData({
    type: "FeatureCollection",
    features: castles.map(({ mine, yard }) => ({
      type: "Feature",
      properties: { mine },
      geometry: { type: "Polygon", coordinates: [[...yard, ...yard.slice(0, 1)]] },
    })),
  });
  (map.getSource(FORT) as GeoJSONSource | undefined)?.setData({
    type: "FeatureCollection",
    features: [
      ...(own?.lines ?? []).map(({ kind, line }) => ({
        type: "Feature" as const,
        properties: { kind },
        geometry: { type: "LineString" as const, coordinates: line },
      })),
      ...(own?.points ?? []).map(({ kind, at }) => ({
        type: "Feature" as const,
        properties: { kind },
        geometry: { type: "Point" as const, coordinates: at },
      })),
    ],
  });
}
