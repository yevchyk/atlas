import { createRng, type PlayerNation } from "@atlas/shared";
import type { Place } from "../battle3d/trees";
import { type Land, lowEdge, nearest, noise, offGreen, offPlots, offRoad, riverHalf, riverLine, smooth } from "./land";
import { arrival, descent, plots, type Spot } from "./plan";

export interface Woods {
  /** Real trees: between the houses and under the walls. */
  near: Place[];
  /** The forest on the hills around, seen from afar only. */
  far: Place[];
}

/** Metres from the root to the top of a tree of scale 1. */
const treeHeight = 9;

/** Lines from the eye on its way in to the town: along each of them the town has to be seen. */
const views: ReadonlyArray<readonly [from: Spot, to: Spot]> = [arrival, descent].flatMap((way) =>
  way.flatMap((from, i) => {
    const next = way[i + 1] ?? from;
    return [0, 0.25, 0.5, 0.75].flatMap((k) => {
      const eye = from.eye.map((v, j) => v + ((next.eye[j] as number) - v) * k) as unknown as Spot;
      return [-52, -26, 0, 26, 52].map((x) => [eye, [x, 12, 42]] as const);
    });
  }),
);

/** Whether a tree with its top at this height stands in the way of the eye that flies in. */
export function hidesTown(x: number, z: number, top: number): boolean {
  return views.some(([from, to]) => {
    const [dx, dz] = [to[0] - from[0], to[2] - from[2]];
    const t = ((x - from[0]) * dx + (z - from[2]) * dz) / (dx * dx + dz * dz);
    if (t < -0.12 || t > 1) return false;
    const away = Math.hypot(from[0] + dx * t - x, from[2] + dz * t - z);
    return away < 7 && top > from[1] + (to[1] - from[1]) * Math.max(0, t) - 2;
  });
}

/** Trees of the town: a few between the houses, brushwood under the cliffs, a forest on the hills around. */
export function treesOf(
  land: Land,
  nation: PlayerNation,
  taken: ReadonlyArray<readonly [number, number, number]>,
  share: number,
): Woods {
  const rng = createRng(911);
  const r = () => rng.next();
  let places: Place[] = [];
  const kindOf = (wild: boolean): Place["kind"] => {
    const roll = r();
    if (nation === "zona") return roll < 0.55 ? "spruce" : "poplar";
    if (wild) return roll < 0.45 ? "spruce" : roll < 0.9 ? "oak" : "poplar";
    return roll < 0.62 ? "oak" : roll < 0.86 ? "poplar" : "spruce";
  };
  const slope = (x: number, z: number) =>
    Math.hypot(land.heightAt(x + 1, z) - land.heightAt(x - 1, z), land.heightAt(x, z + 1) - land.heightAt(x, z - 1)) /
    2;
  const add = (x: number, z: number, wild: boolean, scale: number) => {
    const y = land.heightAt(x, z);
    if (y < 0.9 || slope(x, z) > (wild ? 1.1 : 0.7)) return;
    places.push({ kind: kindOf(wild), x, z, y: y - 0.15, scale });
  };
  // Within the walls.
  for (let i = 0; i < 900 * share && places.length < 46 * share; i++) {
    const [x, z] = [(r() * 2 - 1) * 78, (r() * 2 - 1) * 66 + 6];
    if (lowEdge(x, z) > -7 || offPlots(x, z) < 1.4 || offRoad(x, z) < 2.2 || offGreen(x, z) < 0.6) continue;
    if (taken.some(([a, b, reach]) => Math.hypot(a - x, b - z) < reach + 1.8)) continue;
    add(x, z, false, 0.48 + r() * 0.32);
  }
  // Under the walls and along the river.
  for (let i = 0; i < 300 * share; i++) {
    const a = r() * Math.PI * 2;
    const far = 78 + r() * 44;
    const [x, z] = [Math.cos(a) * far, Math.sin(a) * far];
    if (lowEdge(x, z) < 7 || offRoad(x, z) < 5) continue;
    if (nearest(riverLine, x, z).away < riverHalf + 5) continue;
    add(x, z, true, 0.6 + r() * 0.45);
  }
  const near = places;
  places = [];
  // Beyond the river: groves first, then a thick forest up to the mountains.
  for (let i = 0; i < 9500 * share; i++) {
    const a = r() * Math.PI * 2;
    const far = 118 + r() ** 1.25 * 330;
    const [x, z] = [Math.cos(a) * far, Math.sin(a) * far];
    if (noise(x * 0.018 + 3, z * 0.018) < 0.6 - 0.46 * smooth(125, 230, far)) continue;
    if (nearest(riverLine, x, z).away < riverHalf + 7 || offRoad(x, z) < 7) continue;
    const scale = 0.95 + r() * 0.8;
    if (hidesTown(x, z, land.heightAt(x, z) + treeHeight * scale)) continue;
    add(x, z, true, scale);
  }
  return { near, far: places };
}

/** Places for the houses of townspeople, the best ones first: the town fills them as it grows. */
export function housePlaces(
  land: Land,
  count: number,
): Array<{ x: number; z: number; y: number; yaw: number; size: number }> {
  const rng = createRng(4127);
  const r = () => rng.next();
  const found: Array<{ x: number; z: number; y: number; yaw: number; size: number }> = [];
  const pond = plots["kin-4"];
  for (let i = 0; i < 6000 && found.length < count; i++) {
    const [x, z] = [(r() * 2 - 1) * 70, (r() * 2 - 1) * 62 + 5];
    const size = 0.75 + r() * 0.4;
    const reach = 4.6 * size;
    if (lowEdge(x, z) > -9 - reach || offPlots(x, z) < reach || offRoad(x, z) < reach - 0.6) continue;
    if (offGreen(x, z) < reach) continue;
    if (Math.hypot(pond.x - x, pond.z - z) < 17) continue;
    if (found.some((h) => Math.hypot(h.x - x, h.z - z) < (h.size + size) * 5)) continue;
    // Level ground only: the four corners at one height.
    const corners = [-1, 1].flatMap((a) => [-1, 1].map((b) => land.heightAt(x + a * reach, z + b * reach)));
    const [low, high] = [Math.min(...corners), Math.max(...corners)];
    if (high - low > 0.9) continue;
    // The front looks at the nearest road.
    let [best, yaw] = [Number.POSITIVE_INFINITY, 0];
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const away = offRoad(x + Math.sin(a) * 7, z + Math.cos(a) * 7);
      if (away < best) [best, yaw] = [away, a];
    }
    found.push({ x, z, y: low, yaw: yaw + (r() - 0.5) * 0.3, size });
  }
  return found;
}
