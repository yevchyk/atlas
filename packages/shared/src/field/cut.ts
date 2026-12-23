import type { FieldMap } from "../content/field";

/**
 * Cuts a battle field out of a real place: 320 × 320 m of houses, water, streets and parks.
 * It does not matter where the shapes come from: `tools/fields` feeds it Overture data, the server feeds it
 * map tiles. The result is saved, never cut twice, so ordinary fractions are fine here.
 */

/** Longitude, latitude. */
export type LngLat = readonly [number, number];
type Spot = readonly [number, number];
/** The outer ring first, then holes. Rings may repeat their first point at the end. */
export type PlaceArea = ReadonlyArray<readonly LngLat[]>;

export interface PlaceFeatures {
  buildings: ReadonlyArray<{
    area: PlaceArea;
    kind?: "church" | "civic" | undefined;
    /** Metres. */
    height?: number | undefined;
    floors?: number | undefined;
  }>;
  streets: ReadonlyArray<{
    line: readonly LngLat[];
    /** Centimetres; without it the line is only a path to look at. */
    width?: number | undefined;
    /** Parts of the line that are bridges, as shares of its length. */
    bridges?: ReadonlyArray<readonly [number, number]> | undefined;
  }>;
  water: readonly PlaceArea[];
  parks: readonly PlaceArea[];
  squares: readonly PlaceArea[];
  trees: readonly LngLat[];
}

export interface PlaceSpec {
  id: string;
  name: string;
  city: string;
  credit: string;
  center: { lat: number; lng: number };
  /** Side of the square, centimetres. */
  size?: number | undefined;
  /** Turns the field, degrees: so that streets run along its sides. */
  turn?: number | undefined;
  /** Usual height of houses here, for those whose height nobody has written down. */
  floors?: number | undefined;
  /** Narrower bridges are widened to this: an army must be able to cross. Centimetres. */
  bridgeWidth?: number | undefined;
  /** Bridges that are missing from the data. */
  bridges?: FieldMap["bridges"] | undefined;
}

export const FIELD_SIZE = 32_000;

/** Metres in a degree on the WGS 84 ellipsoid at a latitude; good to centimetres over a field. */
export function metresPerDegree(latitude: number): { lat: number; lng: number } {
  const lat = (latitude * Math.PI) / 180;
  return {
    lat: 111132.92 - 559.82 * Math.cos(2 * lat) + 1.175 * Math.cos(4 * lat),
    lng: 111412.84 * Math.cos(lat) - 93.5 * Math.cos(3 * lat),
  };
}

const areaOf = (ring: readonly Spot[]): number => {
  let a = 0;
  for (const [i, [x0, y0]] of ring.entries()) {
    const [x1, y1] = ring[(i + 1) % ring.length] as Spot;
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
};

/** Drops points that do not change the shape by more than `keep` centimetres (Douglas–Peucker). */
function simplify(line: readonly Spot[], keep: number): Spot[] {
  if (line.length < 3) return [...line];
  const [a, b] = [line[0] as Spot, line[line.length - 1] as Spot];
  let far = 0;
  let at = 0;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  for (let i = 1; i < line.length - 1; i++) {
    const p = line[i] as Spot;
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

function simplifyRing(ring: readonly Spot[], keep: number): Spot[] {
  const [first, last] = [ring[0] as Spot, ring[ring.length - 1] as Spot];
  const open = first[0] === last[0] && first[1] === last[1] ? ring.slice(0, -1) : [...ring];
  const half = Math.floor(open.length / 2);
  if (open.length < 5) return open;
  return [
    ...simplify(open.slice(0, half + 1), keep).slice(0, -1),
    ...simplify([...open.slice(half), open[0] as Spot], keep).slice(0, -1),
  ];
}

/** Keeps the part of a ring inside a square from 0 to `size`, with a margin (Sutherland–Hodgman). */
export function clipRing(ring: readonly Spot[], size: number, margin: number): Spot[] {
  const [low, high] = [-margin, size + margin];
  let out: Spot[] = [...ring];
  for (const [axis, limit, sign] of [
    [0, low, 1],
    [0, high, -1],
    [1, low, 1],
    [1, high, -1],
  ] as const) {
    const within = (p: Spot) => (p[axis] - limit) * sign >= 0;
    const next: Spot[] = [];
    for (const [i, p] of out.entries()) {
      const q = out[(i + 1) % out.length] as Spot;
      if (within(p)) next.push(p);
      if (within(p) !== within(q)) {
        const t = (limit - p[axis]) / (q[axis] - p[axis]);
        next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    }
    out = next;
    if (out.length < 3) return [];
  }
  return out;
}

/** Joins holes to the outer ring by a seam, so one list of points describes a lake with an island. */
function withHoles(outer: Spot[], holes: readonly Spot[][]): Spot[] {
  let ring = areaOf(outer) < 0 ? [...outer].reverse() : outer;
  for (const hole of holes) {
    const inner = areaOf(hole) > 0 ? [...hole].reverse() : hole;
    let best: [number, number, number] = [0, 0, Number.POSITIVE_INFINITY];
    for (const [i, p] of ring.entries()) {
      for (const [j, q] of inner.entries()) {
        const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (d < best[2]) best = [i, j, d];
      }
    }
    const [i, j] = best;
    ring = [...ring.slice(0, i + 1), ...inner.slice(j), ...inner.slice(0, j + 1), ...ring.slice(i)];
  }
  return ring;
}

/** The part of a line between two shares of its length. */
function cutLine(line: readonly Spot[], from: number, to: number): Spot[] {
  const lengths = [0];
  for (let i = 1; i < line.length; i++) {
    const [p, q] = [line[i - 1] as Spot, line[i] as Spot];
    lengths.push((lengths[i - 1] as number) + Math.hypot(q[0] - p[0], q[1] - p[1]));
  }
  const total = lengths[lengths.length - 1] as number;
  const at = (d: number): Spot => {
    const i = Math.max(
      1,
      lengths.findIndex((x) => x >= d),
    );
    const [p, q] = [line[i - 1] as Spot, line[i] as Spot];
    const [before, after] = [lengths[i - 1] as number, lengths[i] as number];
    const t = (d - before) / (after - before || 1);
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  };
  const inner = line.filter((_, i) => {
    const d = lengths[i] as number;
    return d > from * total && d < to * total;
  });
  return [at(from * total), ...inner, at(to * total)];
}

const flat = (points: readonly Spot[]): number[] => points.flatMap(([x, y]) => [Math.round(x), Math.round(y)]);
const between = (low: number, x: number, high: number) => Math.min(high, Math.max(low, x));

function inside(outline: readonly number[], x: number, y: number): boolean {
  let within = false;
  for (let i = 0, j = outline.length - 2; i + 1 < outline.length; j = i, i += 2) {
    const [ax, ay, bx, by] = [outline[i], outline[i + 1], outline[j], outline[j + 1]] as [
      number,
      number,
      number,
      number,
    ];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within;
  }
  return within;
}

/** Whether a line passes over any of the outlines; looked at every two metres. */
function crosses(line: readonly Spot[], outlines: ReadonlyArray<readonly number[]>): boolean {
  return line.some((p, i) => {
    const q = line[i + 1] ?? p;
    const steps = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 200));
    return Array.from({ length: steps }, (_, k) => k / steps).some((t) =>
      outlines.some((o) => inside(o, p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t)),
    );
  });
}

/** Everything of a field except where the armies stand. */
export function cutField(place: PlaceFeatures, spec: PlaceSpec): Omit<FieldMap, "zones"> {
  const size = spec.size ?? FIELD_SIZE;
  const per = metresPerDegree(spec.center.lat);
  const turn = ((spec.turn ?? 0) * Math.PI) / 180;
  const project = ([lng, lat]: LngLat): Spot => {
    const x = (lng - spec.center.lng) * per.lng * 100;
    const y = (spec.center.lat - lat) * per.lat * 100;
    return [x * Math.cos(turn) - y * Math.sin(turn) + size / 2, x * Math.sin(turn) + y * Math.cos(turn) + size / 2];
  };
  const outlines = (areas: readonly PlaceArea[], keep: number, least: number, margin = 1500): number[][] =>
    areas.flatMap((area) => {
      const [outer, ...holes] = area.map((r) => clipRing(simplifyRing(r.map(project), keep), size, margin));
      if (!outer || outer.length < 3 || Math.abs(areaOf(outer)) < least) return [];
      const large = holes.filter((h) => h.length > 2 && Math.abs(areaOf(h)) > least);
      return [flat(withHoles(outer, large))];
    });

  const usual = spec.floors ?? 2;
  const buildings = place.buildings.flatMap(({ area, kind, height, floors }): FieldMap["buildings"] => {
    const outer = area[0];
    if (!outer || outer.length < 3) return [];
    const ring = clipRing(simplifyRing(outer.map(project), 35), size, 1200);
    const square = Math.abs(areaOf(ring)) / 10_000;
    if (ring.length < 3 || square < 14) return [];
    const guess = floors ?? (square < 60 ? 1 : square < 160 ? usual : usual + 1);
    const tall = Math.round((height ?? guess * 3.1 + 0.6) * 10);
    return [{ outline: flat(ring), height: between(26, tall, 260), kind: kind ?? (square > 420 ? "large" : "house") }];
  });

  const water = outlines(place.water, 50, 300_000, 2500);
  const streets: FieldMap["streets"] = [];
  const bridges: FieldMap["bridges"] = [];
  const touches = (line: readonly Spot[]) =>
    line.some(([x, y]) => x > -500 && y > -500 && x < size + 500 && y < size + 500);
  for (const { line: real, width, bridges: parts } of place.streets) {
    if (real.length < 2) continue;
    const line = real.map(project);
    if (touches(line)) {
      streets.push({
        line: flat(simplify(line, 40)),
        width: width ?? 220,
        kind: width === undefined ? "path" : width >= 600 ? "street" : "lane",
      });
    }
    for (const [from, to] of parts ?? []) {
      const part = cutLine(line, from, to);
      // A viaduct over a street is just a street here: only over water does an army need a bridge.
      if (touches(part) && crosses(part, water)) {
        bridges.push({ line: flat(simplify(part, 30)), width: Math.max(spec.bridgeWidth ?? 800, width ?? 0) });
      }
    }
  }
  bridges.push(...(spec.bridges ?? []));

  // Booths and gates that stand on a bridge would close it for the armies.
  const onBridge = ({ outline }: { outline: readonly number[] }) =>
    bridges.some(({ line, width }) => {
      const [ax, ay, bx, by] = line as [number, number, number, number];
      for (let i = 0; i < outline.length; i += 2) {
        const [x, y] = [outline[i] as number, outline[i + 1] as number];
        const long = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
        const t = between(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long, 1);
        if (Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t) < width / 2 + 200) return true;
      }
      return false;
    });

  return {
    id: spec.id,
    name: spec.name,
    city: spec.city,
    size,
    credit: spec.credit,
    buildings: buildings.filter((b) => !onBridge(b)),
    water,
    parks: outlines(place.parks, 60, 600_000),
    squares: outlines(place.squares, 40, 500_000),
    streets,
    bridges,
    trees: flat(place.trees.map(project).filter(([x, y]) => x > 0 && y > 0 && x < size && y < size)),
  };
}
