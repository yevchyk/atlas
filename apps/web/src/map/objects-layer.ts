import type { WorldObjectsConfig } from "@atlas/shared";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import objectsJson from "../../../../content/world/objects.json";

export const objectCatalogue = objectsJson as WorldObjectsConfig;

export function objectName(kind: string): string {
  return objectCatalogue.objects.find((o) => o.id === kind)?.name ?? kind;
}

/**
 * Temporary marker colours until Codex's object icons arrive (assets/manifest.json, object-* ids).
 * Then this layer switches to a symbol layer with icon-image = the object's icon id.
 */
export const objectColors: Record<string, string> = {
  sawmill: "#3f7d3a",
  "ore-mine": "#6b5a4a",
  fair: "#d4a017",
  "water-mill": "#3c7fb8",
  windmill: "#9fb34f",
  "alchemy-lab": "#7a4e9c",
  "sulfur-spring": "#c9b22e",
  "crystal-cave": "#4fb3c9",
  "gem-shoal": "#c2452d",
  chest: "#8a5a2b",
  lair: "#a3261c",
};

export interface MapObject {
  id: string;
  kind: string;
  level: number;
  lat: number;
  lng: number;
}

/** Adds the source and layers for world objects to a map (call once, on load). */
export function addObjectsLayer(map: MapLibreMap, sourceId = "world-objects"): void {
  map.addSource(sourceId, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: `${sourceId}-circles`,
    type: "circle",
    source: sourceId,
    paint: {
      "circle-radius": ["+", 5, ["*", 2, ["get", "level"]]],
      "circle-color": ["get", "color"],
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 2,
    },
  });
  map.addLayer({
    id: `${sourceId}-labels`,
    type: "symbol",
    source: sourceId,
    minzoom: 15,
    layout: {
      "text-field": ["get", "label"],
      "text-font": ["Noto Sans Regular"],
      "text-size": 11,
      "text-offset": [0, 1.4],
      "text-anchor": "top",
    },
    paint: { "text-color": "#3d2f17", "text-halo-color": "#fbf6e8", "text-halo-width": 1.5 },
  });
}

export function setObjects(map: MapLibreMap, objects: MapObject[], sourceId = "world-objects"): void {
  (map.getSource(sourceId) as GeoJSONSource | undefined)?.setData({
    type: "FeatureCollection",
    features: objects.map((o) => ({
      type: "Feature",
      properties: {
        color: objectColors[o.kind] ?? "#555555",
        level: o.level,
        label: `${objectName(o.kind)} ${o.level}`,
      },
      geometry: { type: "Point", coordinates: [o.lng, o.lat] },
    })),
  });
}
