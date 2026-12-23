import type { FieldMap } from "@atlas/shared";
import { cellAt, cellSize, type FieldGrid, findWay, ground, nearestFree, prepareField, solid } from "./grid";
import { clamp, distance, div, type Point } from "./math";

/** Half sizes of a line-up zone, and how far its middle is from the edge of the field. Centimetres. */
const WIDE = 9000;
const DEEP = 3600;
const EDGE = 5500;
/** An army needs this share of its zone to be open ground, percent. */
const LEAST_OPEN = 35;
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
 * ground, with a way between them. Null when the place does not suit a battle.
 */
export function findZones(map: Omit<FieldMap, "zones">): FieldMap["zones"] | null {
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
        const attacker = zone(near ? EDGE : size - EDGE, a, facing);
        const defender = zone(near ? size - EDGE : EDGE, b, (facing + 8) % 16);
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

/** Share of the whole field an army can walk on, percent. A place in the middle of a lake is no battlefield. */
export function walkable(g: FieldGrid): number {
  let open = 0;
  for (let c = 0; c < g.n * g.n; c++) if (!solid(g, c)) open++;
  return div(open * 100, g.n * g.n);
}
