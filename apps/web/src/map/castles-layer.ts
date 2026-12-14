import type { PublicCastleView } from "@atlas/shared";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { spriteSize } from "./objects-layer";
import { paintedWorldOf } from "./painted-world";

/**
 * Castles on the map, at their public points (never an owner's address), drawn with Codex's painted
 * castle. Castles still carry the old faction ids, so every castle uses the Volnytsia sprite for now.
 */
export function addCastlesLayer(map: MapLibreMap, sourceId = "castles"): void {
  map.addSource(sourceId, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: `${sourceId}-marks`,
    type: "symbol",
    source: sourceId,
    layout: {
      "icon-image": "sprite-castle-volnytsia",
      "icon-size": spriteSize(1.1),
      "icon-anchor": "center",
      "icon-allow-overlap": true,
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
      "text-offset": [0, 2.4],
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
  paintedWorldOf(map)?.setClaims(
    sourceId,
    castles.map((castle) => ({ key: castle.id, lng: castle.lng, lat: castle.lat })),
  );
}
