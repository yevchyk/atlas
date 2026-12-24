import {
  type FortProblem,
  type FortView,
  pieceKey,
  pieceProblem,
  prepareField,
  redrawFort,
  scenarioMap,
} from "@atlas/battle/field";
import {
  type Balances,
  type FortPiece,
  type FortRules,
  fortLimits,
  isWall,
  type ResourceId,
  type StructureKind,
} from "@atlas/shared";

/** What the finger does on the plan of a fort. */
export type Tool = StructureKind | "erase";
export type Ground = ReturnType<typeof prepareField>;
export type Spot = Pick<FortPiece, "kind" | "x" | "y" | "dir">;

export const groundOf = (fort: FortView): Ground =>
  prepareField(scenarioMap(fort.map, { castle: fort.castle, zones: fort.map.zones }));

/** A place of the plan in squares of the grid, from its north-western corner. */
export interface GridPoint {
  x: number;
  y: number;
}

/** Near a crossing of two lines it is not clear which one a moving finger means. */
const CROSSING = 0.24;
/** So far, in squares, a finger goes before it is clear where it is going. */
const AIM = 0.4;
/** A finger that goes along a line may tremble so far away from it. */
const TREMBLE = 0.75;

/** The place under the finger: the nearest line for walls, the square for towers. Null outside the yard. */
export function spotAt(kind: StructureKind, at: GridPoint, rules: FortRules, moving = false): Spot | null {
  const { cells } = rules;
  if (at.x < -0.5 || at.y < -0.5 || at.x > cells + 0.5 || at.y > cells + 0.5) return null;
  const square = (n: number) => Math.min(cells - 1, Math.max(0, Math.floor(n)));
  if (!isWall(kind)) return { kind, x: square(at.x), y: square(at.y) };
  const [line, column] = [Math.round(at.y), Math.round(at.x)];
  const [toLine, toColumn] = [Math.abs(at.y - line), Math.abs(at.x - column)];
  if (moving && toLine < CROSSING && toColumn < CROSSING) return null;
  return toLine <= toColumn
    ? { kind, x: square(at.x), y: line, dir: "h" }
    : { kind, x: column, y: square(at.y), dir: "v" };
}

/**
 * One stroke of a finger as places on the plan. A wall goes the way the finger goes, even between two lines, and
 * stays on its line while the finger trembles; a finger that is lifted without having moved means one place.
 */
export function strokeOf(kind: StructureKind, start: GridPoint, rules: FortRules) {
  const { cells } = rules;
  let from = start;
  let dir: "h" | "v" | null = null;
  let line = 0;
  const inside = (p: GridPoint) => p.x >= -0.5 && p.y >= -0.5 && p.x <= cells + 0.5 && p.y <= cells + 0.5;
  const square = (n: number) => Math.min(cells - 1, Math.max(0, Math.floor(n)));
  const wallAt = (p: GridPoint): Spot =>
    dir === "h" ? { kind, x: square(p.x), y: line, dir } : { kind, x: line, y: square(p.y), dir: "v" };
  /** Every place between two points: a quick finger skips squares, a wall must not. */
  const between = (a: GridPoint, b: GridPoint, spot: (p: GridPoint) => Spot): Spot[] => {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) * 4));
    const points = Array.from({ length: steps + 1 }, (_, i) => ({
      x: a.x + ((b.x - a.x) * i) / steps,
      y: a.y + ((b.y - a.y) * i) / steps,
    }));
    return points.filter(inside).map(spot);
  };
  let moved = false;
  return {
    move(to: GridPoint): Spot[] {
      const [dx, dy] = [Math.abs(to.x - from.x), Math.abs(to.y - from.y)];
      if (Math.max(dx, dy) < AIM) return [];
      const first = !moved;
      moved = true;
      if (!isWall(kind)) {
        const spots = between(from, to, (p) => ({ kind, x: square(p.x), y: square(p.y) }));
        from = to;
        return spots;
      }
      const way = dx >= dy ? "h" : "v";
      const across = (p: GridPoint) => (way === "h" ? p.y : p.x);
      if (way !== dir || Math.abs(across(to) - line) > TREMBLE) {
        dir = way;
        line = Math.min(cells, Math.max(0, Math.round(across(first ? from : to))));
      }
      const spots = between(from, to, wallAt);
      from = to;
      return spots;
    },
    /** The finger is up: a touch without a move is a place too. */
    end(): Spot[] {
      const spot = moved ? null : spotAt(kind, start, rules);
      return spot ? [spot] : [];
    },
  };
}

const same = (a: Spot, b: Spot) => isWall(a.kind) === isWall(b.kind) && pieceKey(a) === pieceKey(b);

export const pieceAt = (pieces: readonly FortPiece[], spot: Spot): FortPiece | undefined =>
  pieces.find((p) => same(p, spot));

/** Whatever stands under the finger: a tower in the square first, then the nearest line. */
export function anyAt(pieces: readonly FortPiece[], at: GridPoint, rules: FortRules, moving = false) {
  const [square, line] = [spotAt("trap", at, rules), spotAt("fence", at, rules, moving)];
  return (square && pieceAt(pieces, square)) ?? (line && pieceAt(pieces, line)) ?? undefined;
}

export const without = (pieces: readonly FortPiece[], spot: Spot): FortPiece[] => pieces.filter((p) => !same(p, spot));

/** Puts a piece down, in place of another one on the same line or square. */
export function put(
  pieces: readonly FortPiece[],
  spot: Spot,
  { ground, fort, rules }: { ground: Ground; fort: FortView; rules: FortRules },
): { pieces: FortPiece[] } | { problem: FortProblem } {
  const problem = pieceProblem(ground, spot, fort.castle, rules);
  if (problem) return { problem };
  const rest = without(pieces, spot);
  if (rest.filter((p) => p.kind === spot.kind).length >= fortLimits(rules, fort.townHall)[spot.kind]) {
    return { problem: "too-many" };
  }
  return { pieces: [...rest, spot] };
}

/** What helps most for its price comes first when there is not enough for everything. */
const firstToBuild: readonly StructureKind[] = ["archer-tower", "trap", "gate", "fence", "cannon", "moat"];

/** As much of a wanted fort as the purse can pay for: a plan nobody can afford is no help. */
export function affordable(
  saved: readonly FortPiece[],
  wanted: readonly FortPiece[],
  purse: Balances,
  rules: FortRules,
): FortPiece[] {
  const canPay = (pieces: readonly FortPiece[]) =>
    Object.entries(redrawFort(saved, pieces, rules).pay).every(([r, n]) => purse[r as ResourceId] + n >= 0);
  if (canPay(wanted)) return [...wanted];
  // What stands already is paid for and may only move.
  let built = wanted.filter((p) => pieceAt(saved, p)?.kind === p.kind);
  for (const kind of firstToBuild) {
    for (const piece of wanted) {
      if (piece.kind !== kind || built.includes(piece)) continue;
      const more = [...built, piece];
      if (canPay(more)) built = more;
    }
  }
  return built;
}

/** Whether two plans are the same fort, whatever the order of the pieces. */
export function sameFort(a: readonly FortPiece[], b: readonly FortPiece[]): boolean {
  const list = (pieces: readonly FortPiece[]) =>
    pieces
      .map((p) => `${p.kind}:${pieceKey(p)}`)
      .sort()
      .join();
  return list(a) === list(b);
}
