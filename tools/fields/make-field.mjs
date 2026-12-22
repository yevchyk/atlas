/**
 * Cuts a battle field out of a real city: content/battle/fields/<id>.json.
 *
 *   node tools/fields/make-field.mjs <folder> <prefix> <spec.json>
 *
 * The folder holds GeoJSON of the area from the Overture Maps release (OpenStreetMap and others):
 * <prefix>-building, -segment, -water, -land_use, -land and -infrastructure.geojson.
 * The spec names the field, its centre and the zones where armies line up.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [folder, prefix, specFile] = process.argv.slice(2);
if (!folder || !prefix || !specFile) {
  console.error("usage: node tools/fields/make-field.mjs <folder> <prefix> <spec.json>");
  process.exit(1);
}
const spec = JSON.parse(readFileSync(specFile, "utf8"));
const size = spec.size ?? 32000;
const rad = Math.PI / 180;
// Metres in a degree on the WGS 84 ellipsoid at this latitude; good to centimetres over 300 m.
const lat = spec.center[0] * rad;
const perLat = 111132.92 - 559.82 * Math.cos(2 * lat) + 1.175 * Math.cos(4 * lat);
const perLon = 111412.84 * Math.cos(lat) - 93.5 * Math.cos(3 * lat);
const turn = (spec.turn ?? 0) * rad;
const project = ([lon, la]) => {
  const x = (lon - spec.center[1]) * perLon * 100;
  const y = (spec.center[0] - la) * perLat * 100;
  return [x * Math.cos(turn) - y * Math.sin(turn) + size / 2, x * Math.sin(turn) + y * Math.cos(turn) + size / 2];
};

const load = (type) => JSON.parse(readFileSync(join(folder, `${prefix}-${type}.geojson`), "utf8")).features;
const polygonsOf = (g) => (g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []);
const area = (ring) => {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[(i + 1) % ring.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
};

/** Drops points that do not change the shape by more than `keep` centimetres (Douglas–Peucker). */
function simplify(line, keep) {
  if (line.length < 3) return line;
  const [a, b] = [line[0], line[line.length - 1]];
  let far = 0;
  let at = 0;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  for (let i = 1; i < line.length - 1; i++) {
    const p = line[i];
    const d =
      a[0] === b[0] && a[1] === b[1]
        ? Math.hypot(p[0] - a[0], p[1] - a[1])
        : Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / len;
    if (d > far) {
      far = d;
      at = i;
    }
  }
  if (far <= keep) return [a, b];
  return [...simplify(line.slice(0, at + 1), keep), ...simplify(line.slice(at), keep).slice(1)];
}
const simplifyRing = (ring, keep) => {
  const open = ring.slice(0, -1);
  const half = Math.floor(open.length / 2);
  if (open.length < 5) return open;
  return [
    ...simplify(open.slice(0, half + 1), keep).slice(0, -1),
    ...simplify([...open.slice(half), open[0]], keep).slice(0, -1),
  ];
};

/** Keeps the part of a ring inside the field, with a margin (Sutherland–Hodgman). */
function clip(ring, margin) {
  const low = -margin;
  const high = size + margin;
  let out = ring;
  for (const [axis, limit, sign] of [
    [0, low, 1],
    [0, high, -1],
    [1, low, 1],
    [1, high, -1],
  ]) {
    const inside = (p) => (p[axis] - limit) * sign >= 0;
    const next = [];
    out.forEach((p, i) => {
      const q = out[(i + 1) % out.length];
      if (inside(p)) next.push(p);
      if (inside(p) !== inside(q)) {
        const t = (limit - p[axis]) / (q[axis] - p[axis]);
        next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    });
    out = next;
    if (out.length < 3) return [];
  }
  return out;
}
/** Joins holes to the outer ring by a seam, so one list of points describes a lake with an island. */
function withHoles(outer, holes) {
  let ring = area(outer) < 0 ? [...outer].reverse() : outer;
  for (const hole of holes) {
    const inner = area(hole) > 0 ? [...hole].reverse() : hole;
    let best = [0, 0, Number.POSITIVE_INFINITY];
    ring.forEach((p, i) => {
      inner.forEach((q, j) => {
        const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (d < best[2]) best = [i, j, d];
      });
    });
    const [i, j] = best;
    ring = [...ring.slice(0, i + 1), ...inner.slice(j), ...inner.slice(0, j + 1), ...ring.slice(i)];
  }
  return ring;
}
const flat = (points) => points.flatMap(([x, y]) => [Math.round(x), Math.round(y)]);
const outlines = (features, keep, least, margin = 1500) =>
  features.flatMap((f) =>
    polygonsOf(f.geometry).flatMap((rings) => {
      const [outer, ...holes] = rings.map((r) => clip(simplifyRing(r.map(project), keep), margin));
      if (!outer || outer.length < 3 || Math.abs(area(outer)) < least) return [];
      return [
        flat(
          withHoles(
            outer,
            holes.filter((h) => h.length > 2 && Math.abs(area(h)) > least),
          ),
        ),
      ];
    }),
  );

const buildings = [];
for (const f of load("building")) {
  const p = f.properties;
  for (const rings of polygonsOf(f.geometry)) {
    const ring = clip(simplifyRing(rings[0].map(project), 35), 1200);
    const square = Math.abs(area(ring)) / 10000;
    if (ring.length < 3 || square < 14) continue;
    const kind =
      p.subtype === "religious"
        ? "church"
        : p.subtype === "civic" || p.subtype === "education" || p.subtype === "entertainment"
          ? "civic"
          : square > 420
            ? "large"
            : "house";
    const floors = p.num_floors ?? (square < 60 ? 1 : square < 160 ? (spec.floors ?? 2) : (spec.floors ?? 2) + 1);
    const height = Math.round((p.height ?? floors * 3.1 + 0.6) * 10);
    buildings.push({ outline: flat(ring), height: Math.min(260, Math.max(26, height)), kind });
  }
}

const widths = {
  primary: 1100,
  secondary: 1000,
  tertiary: 850,
  residential: 700,
  pedestrian: 700,
  living_street: 600,
  service: 450,
  unclassified: 600,
};
const streets = [];
const bridges = [];
const touches = (line) => line.some(([x, y]) => x > -500 && y > -500 && x < size + 500 && y < size + 500);
const cut = (line, from, to) => {
  const parts = [0];
  for (let i = 1; i < line.length; i++) {
    parts.push(parts[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  }
  const total = parts[parts.length - 1];
  const at = (d) => {
    const i = Math.max(
      1,
      parts.findIndex((x) => x >= d),
    );
    const t = (d - parts[i - 1]) / (parts[i] - parts[i - 1] || 1);
    return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t];
  };
  return [at(from * total), ...line.filter((_, i) => parts[i] > from * total && parts[i] < to * total), at(to * total)];
};
for (const f of load("segment")) {
  if (f.geometry.type !== "LineString" || f.properties.subtype !== "road") continue;
  const line = f.geometry.coordinates.map(project);
  const kind = f.properties.class;
  const width = widths[kind];
  if (touches(line)) {
    streets.push({
      line: flat(simplify(line, 40)),
      width: width ?? 220,
      kind: width === undefined ? "path" : width >= 600 ? "street" : "lane",
    });
  }
  for (const flag of f.properties.road_flags ?? []) {
    if (!(flag.values ?? []).includes("is_bridge")) continue;
    const part = cut(line, flag.between?.[0] ?? 0, flag.between?.[1] ?? 1);
    if (touches(part))
      bridges.push({ line: flat(simplify(part, 30)), width: Math.max(spec.bridgeWidth ?? 800, width ?? 0) });
  }
}
for (const b of spec.bridges ?? []) bridges.push(b);

// Booths and gates that stand on a bridge would close it for the armies.
const onBridge = ({ outline }) =>
  bridges.some(({ line: [ax, ay, bx, by], width }) => {
    for (let i = 0; i < outline.length; i += 2) {
      const [x, y] = [outline[i], outline[i + 1]];
      const long = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
      const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long));
      if (Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t) < width / 2 + 200) return true;
    }
    return false;
  });

const use = load("land_use");
const land = load("land");
const parks = [
  ...outlines(
    use.filter(
      (f) => ["park", "managed", "horticulture"].includes(f.properties.subtype) && f.properties.class !== "cemetery",
    ),
    60,
    600000,
  ),
  ...outlines(
    land.filter((f) => ["forest", "shrub"].includes(f.properties.subtype)),
    80,
    600000,
  ),
];
const squares = outlines(
  use.filter((f) => f.properties.subtype === "pedestrian"),
  40,
  500000,
);
const water = outlines(load("water"), 50, 300000, 2500);
const trees = load("land")
  .filter((f) => f.geometry.type === "Point" && f.properties.subtype === "tree")
  .map((f) => project(f.geometry.coordinates))
  .filter(([x, y]) => x > 0 && y > 0 && x < size && y < size);

const field = {
  id: spec.id,
  name: spec.name,
  city: spec.city,
  size,
  credit: "© OpenStreetMap contributors, Overture Maps Foundation (ODbL)",
  buildings: buildings.filter((b) => !onBridge(b)),
  water,
  parks,
  squares,
  streets,
  bridges,
  trees: flat(trees),
  zones: spec.zones,
};
const file = new URL(`../../content/battle/fields/${spec.id}.json`, import.meta.url);
writeFileSync(file, `${JSON.stringify(field)}\n`);
console.log(
  `${spec.id}: ${buildings.length} buildings, ${streets.length} streets, ${water.length} water, ${bridges.length} bridges, ${parks.length} parks, ${trees.length} trees`,
);
