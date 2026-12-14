import type { WorldObjectsConfig } from "@atlas/shared";
import type { ExpressionSpecification, GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import objectsJson from "../../../../content/world/objects.json";
import { type ClearingGround, paintedWorldOf } from "./painted-world";

export const objectCatalogue = objectsJson as WorldObjectsConfig;

export function objectName(kind: string): string {
  return objectCatalogue.objects.find((o) => o.id === kind)?.name ?? kind;
}

const spriteUrls = import.meta.glob<string>("../../../../assets/map/sprites/*.png", {
  eager: true,
  query: "?url",
  import: "default",
});

/** Codex's painted sprite for a map thing (assets/map/sprites/<name>.png), registered as `sprite-<name>`. */
export async function loadSprites(map: MapLibreMap): Promise<void> {
  await Promise.all(
    Object.entries(spriteUrls).map(async ([path, url]) => {
      const id = `sprite-${path.slice(path.lastIndexOf("/") + 1, -".png".length)}`;
      if (map.hasImage(id)) return;
      const { data } = await map.loadImage(url);
      if (!map.hasImage(id)) map.addImage(id, data);
    }),
  );
}

/** Sprite sizes at zoom 15 and 17: objects blend into the painted town, only their plot glows. */
export const spriteSize = (scale: number): ExpressionSpecification => [
  "interpolate",
  ["exponential", 2],
  ["zoom"],
  13,
  0.05 * scale,
  15,
  0.1 * scale,
  17,
  0.25 * scale,
];

/** What the ground looks like around each kind of thing. */
const clearingGround: Record<string, ClearingGround> = {
  sawmill: "yard",
  "ore-mine": "yard",
  lair: "yard",
  windmill: "lawn",
  fair: "road",
  outpost: "road",
  "water-mill": "sand",
  "gem-shoal": "sand",
  chest: "lawn",
  "crystal-cave": "yard",
  "alchemy-lab": "road",
  "sulfur-spring": "sand",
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
    id: `${sourceId}-sprites`,
    type: "symbol",
    source: sourceId,
    layout: {
      "icon-image": ["get", "icon"],
      "icon-size": spriteSize(1),
      // Centred on the point, so it sits in the middle of its glowing plot.
      "icon-anchor": "center",
      "icon-allow-overlap": true,
      "symbol-z-order": "viewport-y",
    },
  });
  map.addLayer({
    id: `${sourceId}-labels`,
    type: "symbol",
    source: sourceId,
    minzoom: 17.5,
    layout: {
      "text-field": ["get", "label"],
      "text-font": ["Noto Sans Regular"],
      "text-size": 11,
      "text-offset": [0, 2.4],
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
        icon: `sprite-${o.kind}`,
        level: o.level,
        label: `${objectName(o.kind)} ${o.level}`,
      },
      geometry: { type: "Point", coordinates: [o.lng, o.lat] },
    })),
  });
  paintedWorldOf(map)?.setClaims(
    sourceId,
    objects.map((o) => ({ key: o.id, lng: o.lng, lat: o.lat, ground: clearingGround[o.kind] ?? "yard" })),
  );
}
