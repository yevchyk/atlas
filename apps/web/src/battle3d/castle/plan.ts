import {
  type FortProblem,
  type FortView,
  fortOnField,
  fortProblemWords,
  pieceKey,
  pieceProblem,
  prepareField,
  redrawFort,
  scenarioMap,
  wayToKeep,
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

/** Where a fort is drawn. */
export interface Place {
  ground: Ground;
  fort: Pick<FortView, "castle" | "townHall">;
  rules: FortRules;
}

/** Ends of a wall that are so close, in squares, are two sides of one gap. */
const NARROW = 3.2;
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

/** The name of a piece on the plan: another kind in the same place is another piece. */
export const keyOf = (p: Spot): string => `${p.kind}:${pieceKey(p)}`;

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
  { ground, fort, rules }: Place,
): { pieces: FortPiece[] } | { problem: FortProblem } {
  const problem = pieceProblem(ground, spot, fort.castle, rules);
  if (problem) return { problem };
  const rest = without(pieces, spot);
  if (rest.filter((p) => p.kind === spot.kind).length >= fortLimits(rules, fort.townHall)[spot.kind]) {
    return { problem: "too-many" };
  }
  return { pieces: [...rest, spot] };
}

/** Where walls meet: at a corner of a square, and the ways they leave it. */
export interface Joint extends GridPoint {
  ways: Set<"n" | "s" | "w" | "e">;
  /** A gate has posts of its own. */
  gate: boolean;
  /** The walls that meet here. */
  of: FortPiece[];
}

/** The ends of all walls of the plan that stand, water left out. */
export function jointsOf(pieces: readonly FortPiece[]): Joint[] {
  const joints = new Map<string, Joint>();
  const join = (x: number, y: number, way: "n" | "s" | "w" | "e", piece: FortPiece) => {
    const key = `${x}:${y}`;
    const joint = joints.get(key) ?? { x, y, ways: new Set(), gate: false, of: [] };
    joint.ways.add(way);
    joint.of.push(piece);
    joint.gate ||= piece.kind === "gate";
    joints.set(key, joint);
  };
  for (const piece of pieces) {
    const { kind, x, y, dir, broken } = piece;
    if (!isWall(kind) || kind === "moat" || broken) continue;
    join(x, y, dir === "h" ? "e" : "s", piece);
    if (dir === "h") join(x + 1, y, "w", piece);
    else join(x, y + 1, "n", piece);
  }
  return [...joints.values()];
}

/**
 * Where a wall breaks off in the open: the enemy walks around it there. An end that leans on a house or on water is
 * no gap. Two ends that look at each other across a narrow gap count as one place in the middle.
 */
export function gapsOf(pieces: readonly FortPiece[], { ground, fort, rules }: Place): GridPoint[] {
  const leans = ({ x, y }: GridPoint) =>
    [
      { x, y, dir: "h" as const },
      { x: x - 1, y, dir: "h" as const },
      { x, y, dir: "v" as const },
      { x, y: y - 1, dir: "v" as const },
    ].some((spot) => {
      const problem = pieceProblem(ground, { kind: "fence", ...spot }, fort.castle, rules);
      return problem === "house" || problem === "water";
    });
  /** Whether the way from one end to another leads along its own wall: then there is no gap between them. */
  const back = (from: Joint, to: GridPoint) => {
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    return { n: -dy, s: dy, w: -dx, e: dx }[[...from.ways][0] as "n" | "s" | "w" | "e"] > 0;
  };
  const ends = jointsOf(pieces).filter((j) => j.ways.size === 1 && !leans(j));
  const gaps: GridPoint[] = [];
  while (ends.length > 0) {
    const end = ends.shift() as Joint;
    const far = (j: Joint) => Math.hypot(j.x - end.x, j.y - end.y);
    const other = ends
      .filter((j) => !back(end, j) && !back(j, end))
      .reduce<Joint | null>((best, j) => (best && far(best) <= far(j) ? best : j), null);
    if (other && far(other) <= NARROW) {
      ends.splice(ends.indexOf(other), 1);
      gaps.push({ x: (end.x + other.x) / 2, y: (end.y + other.y) / 2 });
    } else gaps.push({ x: end.x, y: end.y });
  }
  return gaps;
}

/**
 * The way the enemy takes to the keep: on foot round the houses and past the walls that stand, or `over` all of
 * them on wings. From the edge of the field to the keep, in squares of the plan.
 */
export function wayIn(pieces: readonly FortPiece[], { ground, fort, rules }: Place, over: boolean): GridPoint[] {
  const { castle } = fort;
  const from = ground.map.zones.attacker;
  const way = over ? [] : wayToKeep(ground, from, castle, fortOnField(pieces, castle, rules));
  const square = (n: number) => n / rules.step + rules.cells / 2;
  return (way.length > 1 ? way : [from, castle]).map((p) => ({
    x: square(p.x - castle.x),
    y: square(p.y - castle.y),
  }));
}

/** The level of the town hall that lets the first piece of a kind be put up. */
const opensAt = (kind: StructureKind, rules: FortRules) => rules.limits.findIndex((l) => l[kind] > 0) + 1;

/** Why a piece cannot stand here, and what to do about it. */
export function whyNot(problem: FortProblem, kind: StructureKind, townHall: number, rules: FortRules): string {
  if (problem !== "too-many") return fortProblemWords[problem];
  const now = fortLimits(rules, townHall)[kind];
  if (now === 0) return `Для цього потрібна ратуша рівня ${opensAt(kind, rules)}.`;
  const next = rules.limits.findIndex((l, i) => i >= townHall && l[kind] > now);
  return `Усі ${now} вже стоять. ${next < 0 ? "Прибери зайве лопатою." : `Ратуша рівня ${next + 1} дасть ${rules.limits[next]?.[kind]}.`}`;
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
  const list = (pieces: readonly FortPiece[]) => pieces.map(keyOf).sort().join();
  return list(a) === list(b);
}
