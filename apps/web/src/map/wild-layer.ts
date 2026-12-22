import type { WildView } from "@atlas/shared";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";

/** Fighters who wait for a player: a pale ring, gold when they are close enough to be called. */
export function addWildLayer(map: MapLibreMap, sourceId = "wild"): void {
  map.addSource(sourceId, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: `${sourceId}-marks`,
    type: "circle",
    source: sourceId,
    paint: {
      "circle-radius": 9,
      "circle-color": "#15252a",
      "circle-stroke-color": ["case", ["get", "here"], "#f0d28c", "#a9b5b3"],
      "circle-stroke-width": 3,
    },
  });
  map.addLayer({
    id: `${sourceId}-labels`,
    type: "symbol",
    source: sourceId,
    minzoom: 13,
    layout: {
      "text-field": ["get", "label"],
      "text-font": ["Noto Sans Regular"],
      "text-size": 12,
      "text-offset": [0, 1.4],
      "text-anchor": "top",
    },
    paint: { "text-color": "#15252a", "text-halo-color": "#fbf6e8", "text-halo-width": 1.5 },
  });
}

export function setWild(map: MapLibreMap, view: WildView, sourceId = "wild"): void {
  (map.getSource(sourceId) as GeoJSONSource | undefined)?.setData({
    type: "FeatureCollection",
    features: (view.bands ?? []).map((band) => ({
      type: "Feature",
      properties: { here: band.steps <= view.takeSteps, label: `${band.name} +${band.count}` },
      geometry: { type: "Point", coordinates: [band.at.lng, band.at.lat] },
    })),
  });
}
