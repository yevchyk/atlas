import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import type { Around } from "./around";
import { type Mark, markName } from "./marks";

/** Those around who can be called, fought or besieged, over the houses of the map. */
const SOURCE = "around";
export const markSize = ["interpolate", ["linear"], ["zoom"], 12, 0.4, 14.5, 0.62, 15.6, 0.8, 18, 1.3] as const;

function markOfAround(a: Around): Mark {
  if (a.kind === "castle") return { place: a.mine ? "castle" : "castle-foe", tone: a.mine ? "own" : "calm" };
  const face = "card" in a.picture ? a.picture.card : undefined;
  if (a.kind === "lair") return { place: "lair", seal: a.mark, tone: "foe" };
  return { place: "camp", face, seal: a.mark, tone: a.open ? "calm" : "far" };
}

export function addMedallions(map: MapLibreMap, onPick: (key: string) => void): void {
  map.addSource(SOURCE, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: SOURCE,
    type: "symbol",
    source: SOURCE,
    layout: {
      "icon-image": ["get", "icon"],
      "icon-allow-overlap": true,
      "icon-anchor": "bottom",
      "icon-size": markSize as never,
      "symbol-sort-key": ["get", "order"],
    },
  });
  map.on("click", SOURCE, (event) => {
    const key = event.features?.[0]?.properties.key as string | undefined;
    if (key) onPick(key);
  });
}

export function setMedallions(map: MapLibreMap, list: readonly Around[]): void {
  (map.getSource(SOURCE) as GeoJSONSource | undefined)?.setData({
    type: "FeatureCollection",
    features: list.map((a, i) => ({
      type: "Feature",
      properties: { key: a.key, icon: markName(markOfAround(a)), order: -i },
      geometry: { type: "Point", coordinates: [a.at.lng, a.at.lat] },
    })),
  });
}
