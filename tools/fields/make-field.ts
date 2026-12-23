/**
 * Cuts a battle field out of a real city: content/battle/fields/<id>.json.
 *
 *   pnpm --filter @atlas/server exec tsx ../../tools/fields/make-field.ts <folder> <prefix> <spec.json>
 *
 * The folder holds GeoJSON of the area from the Overture Maps release (OpenStreetMap and others):
 * <prefix>-building, -segment, -water, -land_use, -land and -infrastructure.geojson.
 * The spec names the field, its centre and the zones where armies line up. The game's server cuts fields by
 * the same code (`packages/shared/src/field/cut.ts`), only from map tiles.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  cutField,
  type FieldMap,
  type LngLat,
  type PlaceArea,
  type PlaceFeatures,
} from "../../packages/shared/src/index";

const [folder, prefix, specFile] = process.argv.slice(2);
if (!folder || !prefix || !specFile) {
  console.error("usage: make-field.ts <folder> <prefix> <spec.json>");
  process.exit(1);
}

interface Spec {
  id: string;
  name: string;
  city: string;
  center: [number, number];
  size?: number;
  turn?: number;
  floors?: number;
  bridgeWidth?: number;
  bridges?: FieldMap["bridges"];
  zones: FieldMap["zones"];
}
interface Feature {
  geometry:
    | { type: "Polygon"; coordinates: LngLat[][] }
    | { type: "MultiPolygon"; coordinates: LngLat[][][] }
    | { type: "LineString"; coordinates: LngLat[] }
    | { type: "Point"; coordinates: LngLat };
  properties: {
    subtype?: string;
    class?: string;
    height?: number;
    num_floors?: number;
    road_flags?: Array<{ values?: string[]; between?: [number, number] }>;
  };
}

const spec = JSON.parse(readFileSync(resolve(specFile), "utf8")) as Spec;
const load = (type: string): Feature[] =>
  JSON.parse(readFileSync(join(resolve(folder), `${prefix}-${type}.geojson`), "utf8")).features;
const areasOf = (features: Feature[]): PlaceArea[] =>
  features.flatMap(({ geometry: g }): PlaceArea[] =>
    g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [],
  );

/** Centimetres. */
const widths: Record<string, number> = {
  primary: 1100,
  secondary: 1000,
  tertiary: 850,
  residential: 700,
  pedestrian: 700,
  living_street: 600,
  service: 450,
  unclassified: 600,
};
const use = load("land_use");
const land = load("land");

const place: PlaceFeatures = {
  buildings: load("building").flatMap((f) => {
    const { subtype, height, num_floors: floors } = f.properties;
    const kind =
      subtype === "religious"
        ? ("church" as const)
        : ["civic", "education", "entertainment"].includes(subtype ?? "")
          ? ("civic" as const)
          : undefined;
    return areasOf([f]).map((area) => ({ area, kind, height, floors }));
  }),
  streets: load("segment").flatMap((f) =>
    f.geometry.type === "LineString" && f.properties.subtype === "road"
      ? [
          {
            line: f.geometry.coordinates,
            width: widths[f.properties.class ?? ""],
            bridges: (f.properties.road_flags ?? [])
              .filter((flag) => flag.values?.includes("is_bridge"))
              .map((flag) => flag.between ?? ([0, 1] as const)),
          },
        ]
      : [],
  ),
  water: areasOf(load("water")),
  parks: areasOf([
    ...use.filter(
      ({ properties: p }) => ["park", "managed", "horticulture"].includes(p.subtype ?? "") && p.class !== "cemetery",
    ),
    ...land.filter(({ properties: p }) => ["forest", "shrub"].includes(p.subtype ?? "")),
  ]),
  squares: areasOf(use.filter(({ properties: p }) => p.subtype === "pedestrian")),
  trees: land.flatMap(({ geometry: g, properties: p }) =>
    g.type === "Point" && p.subtype === "tree" ? [g.coordinates] : [],
  ),
};

const { zones, center, ...rest } = spec;
const field: FieldMap = {
  ...cutField(place, {
    ...rest,
    center: { lat: center[0], lng: center[1] },
    credit: "© OpenStreetMap contributors, Overture Maps Foundation (ODbL)",
  }),
  zones,
};
writeFileSync(new URL(`../../content/battle/fields/${spec.id}.json`, import.meta.url), `${JSON.stringify(field)}\n`);
console.log(
  `${spec.id}: ${field.buildings.length} buildings, ${field.streets.length} streets, ${field.water.length} water, ${field.bridges.length} bridges, ${field.parks.length} parks, ${field.trees.length / 2} trees`,
);
