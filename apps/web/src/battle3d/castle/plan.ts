import {
  type FortProblem,
  type FortView,
  pieceKey,
  pieceProblem,
  prepareField,
  scenarioMap,
} from "@atlas/battle/field";
import { type FortPiece, type FortRules, fortLimits, isWall, type StructureKind } from "@atlas/shared";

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

/** Whether two plans are the same fort, whatever the order of the pieces. */
export function sameFort(a: readonly FortPiece[], b: readonly FortPiece[]): boolean {
  const list = (pieces: readonly FortPiece[]) =>
    pieces
      .map((p) => `${p.kind}:${pieceKey(p)}`)
      .sort()
      .join();
  return list(a) === list(b);
}
