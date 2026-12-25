import {
  type FieldGrid,
  findWay,
  ground,
  lineIsFree,
  nearestFree,
  type Point,
  type Squad,
  solid,
} from "@atlas/battle/field";

/** Goals closer than this have the same road, centimetres. */
const SAME = 600;

/**
 * The road of a squad on foot, for the line on the ground: around the houses and over the bridges. The engine says
 * it a moment after the order; until then, and while the battle stands still, the page finds it by itself.
 */
export class Roads {
  private known = new Map<string, { of: string; road: Point[] }>();

  constructor(private readonly grid: FieldGrid) {}

  /** Corners between the squad and `to`; none when nothing stands in between. */
  to(s: Pick<Squad, "id" | "x" | "y" | "way">, to: Point): Point[] {
    const g = this.grid;
    const free = (cell: number) => !solid(g, cell);
    if (lineIsFree(g, s, to, free)) return [];
    if (s.way.length > 1) return s.way.slice(0, -1);
    const of = [s.x, s.y, to.x, to.y].map((k) => Math.round(k / SAME)).join(" ");
    const old = this.known.get(s.id);
    if (old?.of === of) return old.road;
    const goal = nearestFree(g, to, free);
    const found = goal && findWay(g, s, goal, (cell) => (free(cell) ? priceOf(g, cell) : Number.POSITIVE_INFINITY));
    const road = found ? found.slice(0, -1) : [];
    this.known.set(s.id, { of, road });
    return road;
  }
}

/** As the engine counts it: streets are quick, parks slow, and nobody likes to brush against a wall. */
function priceOf(g: FieldGrid, cell: number): number {
  const kind = g.ground[cell];
  if (kind === ground.bridge) return 80;
  const near = g.room[cell] === 1 ? 70 : g.room[cell] === 2 ? 20 : 0;
  return near + (kind === ground.street ? 80 : kind === ground.park ? 133 : 100);
}
