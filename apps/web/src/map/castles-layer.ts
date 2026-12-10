import type { PublicCastleView } from "@atlas/shared";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";

/**
 * Castles on the map, at their public points (never an owner's address). Until Codex's castle icons
 * arrive (issue C10), a square-ish marker: dark for others, gold for mine.
 */
export function addCastlesLayer(map: MapLibreMap, sourceId = "castles"): void {
  map.addSource(sourceId, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: `${sourceId}-marks`,
    type: "circle",
    source: sourceId,
    paint: {
      "circle-radius": 11,
      "circle-color": ["case", ["get", "mine"], "#d4a017", "#4a3b2a"],
      "circle-stroke-color": "#fbf6e8",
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
      "text-offset": [0, 1.6],
      "text-anchor": "top",
    },
    paint: { "text-color": "#3d2f17", "text-halo-color": "#fbf6e8", "text-halo-width": 1.5 },
  });
}

export function setCastles(map: MapLibreMap, castles: PublicCastleView[], sourceId = "castles"): void {
  (map.getSource(sourceId) as GeoJSONSource | undefined)?.setData({
    type: "FeatureCollection",
    features: castles.map((castle) => ({
      type: "Feature",
      properties: { mine: castle.mine, label: castle.mine ? "Мій замок" : `Замок · ${castle.ownerName}` },
      geometry: { type: "Point", coordinates: [castle.lng, castle.lat] },
    })),
  });
}
