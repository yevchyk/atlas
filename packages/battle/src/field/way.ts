import { alongLine, cellSize, type FieldGrid, findWay, ground, nearestFree, solid, wallReach } from "./grid";
import { distance, div, type Point } from "./math";
import type { StructureSetup } from "./setup";

/** How those on foot find their way: what the ground costs them, and how a horde comes to a castle. */

/** What a square costs when nobody else is around: streets are quick, parks slow, corners tight. */
export function groundPrice(grid: FieldGrid, cell: number): number {
  const [kind, room] = [grid.ground[cell] as number, grid.room[cell] as number];
  const bridge = kind === ground.bridge;
  const price = kind === ground.street || bridge ? 80 : kind === ground.park ? 133 : 100;
  return price + (bridge || room > 2 ? 0 : room === 1 ? 70 : 20);
}

/**
 * What the enemy's walls add to that: to break one is dearer than a long way round it. A moat looks harmless from
 * afar, so nobody walks far around it.
 */
export const wallPrice = { fence: 1100, gate: 700, moat: 160 } as const;

type Wall = Pick<StructureSetup, "kind" | "a" | "b">;

/** The squares a wall stands on. */
export const underWall = (grid: FieldGrid, { a, b = a }: Wall, visit: (cell: number) => void) =>
  alongLine(grid.n, [a.x, a.y, b.x, b.y], wallReach, visit);

/** The way on foot from the edge of the field to the foot of a keep, past the walls that stand. Empty when there is none. */
export function wayToKeep(
  grid: FieldGrid,
  from: Point,
  keep: Point & { size: number },
  walls: readonly Wall[],
): Point[] {
  const dear = new Map<number, number>();
  for (const wall of walls) {
    const { kind } = wall;
    if (kind !== "fence" && kind !== "gate" && kind !== "moat") continue;
    underWall(grid, wall, (c) => dear.set(c, Math.max(wallPrice[kind], dear.get(c) ?? 0)));
  }
  const start = nearestFree(grid, from, (c) => !solid(grid, c));
  if (!start) return [];
  // The side of the keep they come to first is good enough for them: a wall that hugs it stands still further out.
  const foot = div(keep.size, 2) + cellSize;
  const price = (c: number) => (solid(grid, c) ? Infinity : groundPrice(grid, c) + (dear.get(c) ?? 0));
  const way = findWay(grid, start, keep, price, foot);
  return way ? [start, ...way] : [];
}

/** Points along a way, so many centimetres apart or closer. */
export function stepsAlong(way: readonly Point[], step = cellSize * 2): Point[] {
  const out: Point[] = [];
  for (let i = 1; i < way.length; i++) {
    const [a, b] = [way[i - 1] as Point, way[i] as Point];
    const n = Math.max(1, Math.ceil(distance(a, b) / step));
    for (let k = 0; k < n; k++) out.push({ x: a.x + div((b.x - a.x) * k, n), y: a.y + div((b.y - a.y) * k, n) });
  }
  return [...out, ...way.slice(-1)];
}
