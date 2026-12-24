import type { WorldObjectsConfig } from "@atlas/shared";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import objectsJson from "../../../../content/world/objects.json";
import { tones } from "./dress";
import { markName } from "./marks";
import { markSize } from "./medallions";

export const objectCatalogue = objectsJson as WorldObjectsConfig;

export function objectName(kind: string): string {
  return objectCatalogue.objects.find((o) => o.id === kind)?.name ?? kind;
}

export interface MapObject {
  id: string;
  kind: string;
  level: number;
  lat: number;
  lng: number;
}

/** Adds the source and layers for world objects to a map (call once, on load): each is its painted building. */
export function addObjectsLayer(map: MapLibreMap, sourceId = "world-objects"): void {
  map.addSource(sourceId, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: `${sourceId}-places`,
    type: "symbol",
    source: sourceId,
    layout: {
      "icon-image": ["get", "icon"],
      "icon-allow-overlap": true,
      "icon-anchor": "bottom",
      "icon-size": markSize as never,
    },
  });
  map.addLayer({
    id: `${sourceId}-labels`,
    type: "symbol",
    source: sourceId,
    minzoom: 15.6,
    layout: {
      "text-field": ["get", "label"],
      "text-font": ["Noto Sans Regular"],
      "text-size": 12,
      "text-offset": [0, 0.2],
      "text-anchor": "top",
    },
    paint: { "text-color": tones.word, "text-halo-color": tones.edge, "text-halo-width": 1.6 },
  });
}

export function setObjects(map: MapLibreMap, objects: MapObject[], sourceId = "world-objects"): void {
  (map.getSource(sourceId) as GeoJSONSource | undefined)?.setData({
    type: "FeatureCollection",
    features: objects.map((o) => ({
      type: "Feature",
      properties: {
        icon: markName({ place: o.kind, seal: o.level > 1 ? `${o.level}` : undefined }),
        label: objectName(o.kind),
      },
      geometry: { type: "Point", coordinates: [o.lng, o.lat] },
    })),
  });
}
