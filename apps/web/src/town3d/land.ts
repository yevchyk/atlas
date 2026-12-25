import { bridge, green, heights, type Point, plots, type Road, river, roads, stairs } from "./plan";

/**
 * The hill of the town as numbers: how high the ground is at any place. Everything else (the mesh, trees,
 * houses, people, the camera) asks here, so nobody floats and nobody digs in.
 */

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

const hash = (x: number, y: number) => {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Soft noise, 0..1; one hill per unit. */
export function noise(x: number, y: number): number {
  const [x0, y0] = [Math.floor(x), Math.floor(y)];
  const [fx, fy] = [x - x0, y - y0];
  const [sx, sy] = [fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)];
  return mix(mix(hash(x0, y0), hash(x0 + 1, y0), sx), mix(hash(x0, y0 + 1), hash(x0 + 1, y0 + 1), sx), sy);
}

/** A smooth line through the points, `n` steps between neighbours. */
export function curve<T extends readonly number[]>(points: readonly T[], n: number): number[][] {
  const out: number[][] = [];
  const at = (i: number) => points[clamp(i, 0, points.length - 1)] as T;
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push(
        b.map((_, j) => {
          const [p, q, r, s] = [a[j], b[j], c[j], d[j]] as [number, number, number, number];
          return 0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t * t + (3 * q - p - 3 * r + s) * t ** 3);
        }),
      );
    }
  }
  out.push([...at(points.length - 1)]);
  return out;
}

export interface Near {
  away: number;
  /** The rest of the numbers of the line at the nearest place. */
  at: number[];
  /** Direction of the line there. */
  dx: number;
  dz: number;
}

/** The nearest place of a line to a point. */
export function nearest(line: ReadonlyArray<readonly number[]>, x: number, z: number): Near {
  let best: Near = { away: Number.POSITIVE_INFINITY, at: line[0] as number[], dx: 0, dz: 1 };
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]] as [number[], number[]];
    const [ax, az, bx, bz] = [a[0], a[1], b[0], b[1]] as [number, number, number, number];
    const [dx, dz] = [bx - ax, bz - az];
    const long = dx * dx + dz * dz || 1e-9;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / long);
    const away = Math.hypot(ax + dx * t - x, az + dz * t - z);
    if (away < best.away) {
      const l = Math.sqrt(long);
      best = { away, at: a.map((v, j) => mix(v, b[j] as number, t)), dx: dx / l, dz: dz / l };
    }
  }
  return best;
}

export const riverLine = curve(river, 8);
export const roadLines: ReadonlyArray<{ road: Road; line: number[][] }> = roads.map((road) => ({
  road,
  line: curve(road.line, 8),
}));

/** Half the river from bank to bank, metres. */
export const riverHalf = 15;

/** Distance over the edge of a terrace: below 0 is on it. The edge wanders, no hill is an ellipse. */
function overEdge(x: number, z: number, cx: number, cz: number, rx: number, rz: number, rough: number): number {
  const [ux, uz] = [(x - cx) / rx, (z - cz) / rz];
  const d = Math.hypot(ux, uz);
  const a = Math.atan2(uz, ux);
  const wander =
    Math.sin(a * 3 + 1.1) * 0.5 + Math.sin(a * 5 - 0.6) * 0.32 + (noise(x * 0.12 + 40, z * 0.12) - 0.5) * 1.3;
  return (d - 1) * Math.min(rx, rz) - wander * rough;
}

export const lowEdge = (x: number, z: number) => overEdge(x, z, 0, 6, 77, 63, 1.8);
const middleEdge = (x: number, z: number) => overEdge(x, z, -1, -14, 42, 36, 1.5);
const crownEdge = (x: number, z: number) => overEdge(x, z, 0, -30, 21, 17, 0.7);

const pond = { x: plots["kin-4"].x, z: plots["kin-4"].z, reach: 11.5 } as const;
/** Water of the pond where the willow stands, metres above the river. */
export const pondLevel = heights.low - 0.35;

export interface Land {
  heightAt(x: number, z: number): number;
  /** 1 in the river or in the pond, 0 on dry land. */
  pond: boolean;
}

/** The land of a town; only the Free land has the pond with the willow. */
export function createLand(withPond: boolean): Land {
  const wild = (x: number, z: number, water: number): number => {
    const far = Math.hypot(x, z);
    // Meadows by the river, then hills under the forest, then mountains in the haze.
    const meadow = 3.4 + noise(x * 0.02, z * 0.02) * 5 + smooth(18, 70, water) * 3.5;
    const hills = smooth(170, 420, far) * (18 + noise(x * 0.008 + 9, z * 0.008) * 62);
    const north = smooth(-70, -210, z) * (10 + noise(x * 0.013, z * 0.013 + 5) * 26);
    // The valley stays wide: hills step back from the water.
    return meadow + (hills + north) * smooth(14, 150, water);
  };
  const heightAt = (x: number, z: number): number => {
    const far = Math.hypot(x, z);
    const water = nearest(riverLine, x, z).away;
    let h = wild(x, z, water);
    if (far < 130) {
      const [a, b, c] = [lowEdge(x, z), middleEdge(x, z), crownEdge(x, z)];
      const bump = (noise(x * 0.09, z * 0.09) - 0.5) * 0.5;
      // Cliffs over the water, and in the north a neck of land that joins the hill to the forest.
      const neck = smooth(-44, -96, z) * (1 - smooth(20, 46, Math.abs(x)));
      const cliff = 1 - smooth(0, mix(8, 34, neck), a);
      h = mix(h, heights.low + bump * 0.6, cliff);
      h = Math.max(h, mix(h, heights.middle + bump * 0.25, 1 - smooth(-0.6, 5.2, b)));
      h = Math.max(h, mix(h, heights.crown, 1 - smooth(-0.6, 4.4, c)));
      if (withPond) {
        const d = Math.hypot(x - pond.x, z - pond.z) + (noise(x * 0.2, z * 0.2) - 0.5) * 2.4;
        const bowl = 1 - smooth(pond.reach - 2.2, pond.reach + 0.8, d);
        const islet = 1 - smooth(2.6, 6.2, d);
        h = mix(h, mix(heights.low - 2.4, heights.low + 0.75, islet), bowl);
      }
    }
    // The steps from the green to the market go up a ramp cut into the cliff.
    if (z > stairs.top - 2 && z < stairs.foot + 1) {
      const up = clamp((stairs.foot - z) / (stairs.foot - stairs.top));
      const ends = smooth(stairs.top - 2, stairs.top, z) * (1 - smooth(stairs.foot, stairs.foot + 1, z));
      const beside = 1 - smooth(stairs.wide / 2 + 0.3, stairs.wide / 2 + 2.4, Math.abs(x - stairs.x));
      h = mix(h, mix(heights.low, heights.middle, up), beside * ends);
    }
    // The bed of the river and its banks.
    const bed = 1 - smooth(riverHalf - 5, riverHalf + 6, water + (noise(x * 0.07, z * 0.07 + 3) - 0.5) * 6);
    h = mix(h, -3.2, bed);
    // Roads cut into slopes and lie on embankments; over the river goes the bridge.
    if (far < 200) {
      for (const { road, line } of roadLines) {
        const near = nearest(line, x, z);
        const reach = road.wide / 2;
        if (near.away > reach + 7) continue;
        const onBridge = near.at[1] !== undefined && road === roads[0] ? overBridge(near.at[1] as number) : 0;
        h = mix(h, near.at[2] as number, (1 - smooth(reach, reach + 6, near.away)) * (1 - onBridge));
      }
    }
    return h;
  };
  return { heightAt, pond: withPond };
}

/** 1 where the road runs on the bridge and the ground under it must stay as it is. */
function overBridge(z: number): number {
  return smooth(bridge.from[1] - 1, bridge.from[1] + 3, z) * (1 - smooth(bridge.to[1] - 5, bridge.to[1], z));
}

/** Metres from the edge of the nearest road; below 0 on it. */
export function offRoad(x: number, z: number): number {
  let least = Number.POSITIVE_INFINITY;
  for (const { road, line } of roadLines) least = Math.min(least, nearest(line, x, z).away - road.wide / 2);
  return least;
}

/** Metres from the edge of the nearest plot; below 0 inside one. */
export function offPlots(x: number, z: number): number {
  return Math.min(...Object.values(plots).map((p) => Math.hypot(p.x - x, p.z - z) - p.reach));
}

/** Metres from the edge of the green; below 0 on it. */
export const offGreen = (x: number, z: number): number =>
  Math.max(Math.abs(x - green.x) - green.half[0], Math.abs(z - green.z) - green.half[1]);

/** The line of the walls: a little inside of the edge of the hill, from the gate round to the gate. */
export function wallLine(pieces: number): Point[] {
  const out: Point[] = [];
  const middle = 6;
  for (let i = 0; i < pieces; i++) {
    // The gate looks south, a bit to the east.
    const a = Math.PI / 2 - 0.19 + (i / pieces) * Math.PI * 2;
    const [cx, sz] = [Math.cos(a), Math.sin(a)];
    let [near, far] = [30, 100];
    for (let k = 0; k < 18; k++) {
      const r = (near + far) / 2;
      if (lowEdge(cx * r, middle + sz * r) < -4.2) near = r;
      else far = r;
    }
    out.push([cx * near, middle + sz * near]);
  }
  return out;
}
