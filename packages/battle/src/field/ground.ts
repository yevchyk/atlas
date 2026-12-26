import { type CastleSide, castleSides, type FieldMap } from "@atlas/shared";
import {
  cellAt,
  cellSize,
  type FieldGrid,
  findWay,
  ground,
  LEAST_OPEN,
  nearestFree,
  prepareField,
  solid,
  spread,
} from "./grid";
import { clamp, distance, div, type Point } from "./math";

/** Half sizes of a line-up zone, and how far its middle is from the edge of the field. Centimetres. */
const WIDE = 9000;
const DEEP = 3600;
const EDGE = 5500;
/** The way to the enemy may be this many times longer than the straight line, percent. */
const LONGEST_WAY = 190;

type Zone = FieldMap["zones"]["attacker"];

const roomy = (g: FieldGrid) => (c: number) => !solid(g, c) && (g.room[c] as number) > 1;

/** Share of a zone where a squad can stand, percent. A river through it would tear the army apart. */
function openShare(g: FieldGrid, zone: Zone): number {
  const free = roomy(g);
  let [open, wet, all] = [0, 0, 0];
  for (let y = zone.y - zone.h; y < zone.y + zone.h; y += cellSize) {
    for (let x = zone.x - zone.w; x < zone.x + zone.w; x += cellSize) {
      all++;
      if (x < 0 || y < 0 || x >= g.map.size || y >= g.map.size) continue;
      const c = cellAt(g, { x, y });
      if (free(c)) open++;
      else if (g.ground[c] === ground.water) wet++;
    }
  }
  return div((open - div(wet, 2)) * 100, all);
}

/** Length of the way between two places, or null when there is none. */
function wayLength(g: FieldGrid, from: Point, to: Point): number | null {
  const free = roomy(g);
  const [a, b] = [nearestFree(g, from, free, 20), nearestFree(g, to, free, 20)];
  if (!a || !b) return null;
  const way = findWay(g, a, b, (c) => (solid(g, c) ? Infinity : (g.room[c] as number) < 2 ? 200 : 100));
  const last = way?.at(-1);
  if (!way || !last || distance(last, b) > cellSize * 3) return null;
  let length = 0;
  let at = a;
  for (const p of way) {
    length += distance(at, p);
    at = p;
  }
  return length;
}

/**
 * Finds where two armies can line up on a map nobody has prepared by hand: across from each other, on open
 * ground, with a way between them. Null when the place does not suit a battle. With a larger `edge` they stand
 * closer to each other.
 */
export function findZones(map: Omit<FieldMap, "zones">, edge = EDGE): FieldMap["zones"] | null {
  const { size } = map;
  const nowhere: Zone = { x: div(size, 2), y: div(size, 2), w: 0, h: 0, facing: 0 };
  const g = prepareField({ ...map, zones: { attacker: nowhere, defender: nowhere } });
  const middle = div(size, 2);
  let best: { zones: FieldMap["zones"]; score: number } | null = null;
  // From the west, from the south, from the east, from the north.
  for (const facing of [4, 0, 12, 8]) {
    const along = facing === 4 || facing === 12;
    const near = facing === 4 || facing === 8;
    const zone = (depth: number, shift: number, face: number): Zone => {
      const side = clamp(middle + shift, WIDE + 500, size - WIDE - 500);
      return along
        ? { x: depth, y: side, w: DEEP, h: WIDE, facing: face }
        : { x: side, y: depth, w: WIDE, h: DEEP, facing: face };
    };
    for (const a of [0, 4000, -4000]) {
      for (const b of [0, 4000, -4000]) {
        const attacker = zone(near ? edge : size - edge, a, facing);
        const defender = zone(near ? size - edge : edge, b, (facing + 8) % 16);
        const open = Math.min(openShare(g, attacker), openShare(g, defender));
        if (open < LEAST_OPEN || (best && open < best.score)) continue;
        const straight = distance(attacker, defender);
        const way = wayLength(g, attacker, defender);
        if (way === null || way * 100 > straight * LONGEST_WAY) continue;
        const score = open - div(Math.max(0, way * 100 - straight * 100), straight * 4);
        if (!best || score > best.score) best = { zones: { attacker, defender }, score };
      }
    }
  }
  return best?.zones ?? null;
}

/** Half the width of the lane between two armies, and how far it goes on behind them. Centimetres. */
const LANE = 3000;
const BEHIND = 1500;

/**
 * Share of open ground between the two armies, percent. It is where they fight: among roofs and courtyards a player
 * sees flags and no fighters.
 */
export function openLane(map: FieldMap): number {
  const g = prepareField(map);
  const free = roomy(g);
  const { attacker: from, defender: to } = map.zones;
  const far = Math.max(1, distance(from, to));
  let [open, all] = [0, 0];
  for (let along = -BEHIND; along <= far + BEHIND; along += cellSize) {
    for (let side = -LANE; side <= LANE; side += cellSize) {
      const x = from.x + div((to.x - from.x) * along - (to.y - from.y) * side, far);
      const y = from.y + div((to.y - from.y) * along + (to.x - from.x) * side, far);
      all++;
      if (x >= 0 && y >= 0 && x < map.size && y < map.size && free(cellAt(g, { x, y }))) open++;
    }
  }
  return div(open * 100, all);
}

/**
 * How an army gets to a place from one side of the field: over dry `land`; only over a `bridge`; only through the
 * `water`, because it stands on the far bank; not at all, because a `river` or `houses` leave no room to stand.
 */
export type SideWay = "land" | "bridge" | "water" | "river" | "houses";
export interface Approach {
  side: CastleSide;
  way: SideWay;
  /** Where an army lines up there; null where it cannot stand. */
  zone: Zone | null;
  /** How good the place is for an army; only to compare the sides with each other. */
  score: number;
}

/** Those who come from a side look away from it. */
const facingFrom: Record<CastleSide, number> = { west: 4, south: 0, east: 12, north: 8 };

/** Every side of the field for an army that comes for one place and lines up at least `clear` away from it. */
export function approaches(map: Omit<FieldMap, "zones">, target: Point, clear: number): Approach[] {
  const { size } = map;
  const nowhere: Zone = { x: div(size, 2), y: div(size, 2), w: 0, h: 0, facing: 0 };
  const g = prepareField({ ...map, zones: { attacker: nowhere, defender: nowhere } });
  const edge = EDGE - 1000;
  /** Everywhere somebody gets to from the target who does not mind what `free` lets through. */
  const reached = (free: (c: number) => boolean) => {
    const seen = new Uint8Array(g.n * g.n);
    const start = cellAt(g, nearestFree(g, target, (c) => !solid(g, c)) ?? target);
    spread(
      g.n,
      [start],
      (c) => !seen[c] && free(c),
      (c) => {
        seen[c] = 1;
      },
    );
    return seen;
  };
  const dry = reached((c) => !solid(g, c) && g.ground[c] !== ground.bridge);
  const swum = reached((c) => g.ground[c] !== ground.building);
  const thisBank = reached((c) => g.ground[c] !== ground.water && g.ground[c] !== ground.bridge);

  return castleSides.map((side): Approach => {
    const facing = facingFrom[side];
    const along = side === "west" || side === "east";
    const depth = side === "west" || side === "north" ? edge : size - edge;
    const zoneAt = (shift: number): Zone => {
      const across = clamp((along ? target.y : target.x) + shift, WIDE + 500, size - WIDE - 500);
      return along
        ? { x: depth, y: across, w: DEEP, h: WIDE, facing }
        : { x: across, y: depth, w: WIDE, h: DEEP, facing };
    };
    const room = Math.abs((along ? target.x : target.y) - depth) >= clear + DEEP;
    const zones = room ? [0, 4000, -4000, 7000, -7000].map((shift) => ({ shift, zone: zoneAt(shift) })) : [];

    let best: { zone: Zone; score: number } | null = null;
    for (const { shift, zone } of zones) {
      const open = openShare(g, zone);
      const way = open < LEAST_OPEN ? null : wayLength(g, zone, target);
      if (way === null) continue;
      const straight = Math.max(1, distance(zone, target));
      const score = open - div(Math.max(0, way - straight) * 60, straight) - div(Math.abs(shift), 1000);
      if (!best || score > best.score) best = { zone, score };
    }
    if (best) {
      const foot = nearestFree(g, best.zone, (c) => roomy(g)(c) && g.ground[c] !== ground.bridge, 20);
      return { side, way: foot && dry[cellAt(g, foot)] ? "land" : "bridge", ...best };
    }
    // Nobody walks here from there. Is there a far bank to stand on?
    for (const { shift, zone } of zones) {
      const there = prepareField({ ...map, zones: { attacker: zone, defender: nowhere } });
      const score = openShare(there, zone) - div(Math.abs(shift), 1000);
      const foot = nearestFree(there, zone, roomy(there), 20);
      if (!foot || score < LEAST_OPEN || !solid(g, cellAt(g, foot)) || !swum[cellAt(g, foot)]) continue;
      if (!best || score > best.score) best = { zone, score };
    }
    if (best) return { side, way: "water", ...best };
    return { side, way: farBank(g, zoneAt(0), thisBank) ? "river" : "houses", zone: null, score: 0 };
  });
}

/** Whether nearly everything in a zone is water or lies behind it. */
function farBank(g: FieldGrid, zone: Zone, thisBank: Uint8Array): boolean {
  let [near, all] = [0, 0];
  for (let y = zone.y - zone.h; y < zone.y + zone.h; y += cellSize) {
    for (let x = zone.x - zone.w; x < zone.x + zone.w; x += cellSize) {
      all++;
      if (thisBank[cellAt(g, { x, y })]) near++;
    }
  }
  return near * 100 < all * LEAST_OPEN;
}

/** Share of the whole field an army can walk on, percent. A place in the middle of a lake is no battlefield. */
export function walkable(g: FieldGrid): number {
  let open = 0;
  for (let c = 0; c < g.n * g.n; c++) if (!solid(g, c)) open++;
  return div(open * 100, g.n * g.n);
}
