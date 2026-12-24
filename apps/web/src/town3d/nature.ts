import { createRng, type PlayerNation } from "@atlas/shared";
import type { Place } from "../battle3d/trees";
import { type Land, lowEdge, nearest, noise, offPlots, offRoad, riverHalf, riverLine, smooth } from "./land";
import { plots, skyWays } from "./plan";

export interface Woods {
  /** Real trees: between the houses and under the walls. */
  near: Place[];
  /** The forest on the hills around, seen from afar only. */
  far: Place[];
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
    if (lowEdge(x, z) > -7 || offPlots(x, z) < 1.4 || offRoad(x, z) < 2.2) continue;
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
    if (skyWays.some((way) => nearest(way, x, z).away < 24)) continue;
    add(x, z, true, 0.95 + r() * 0.8);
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
