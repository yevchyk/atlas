import {
  type Army,
  addToArmy,
  type BattleFormatId,
  type CastleSide,
  castleSides,
  enemyOfWorth,
  type FieldMap,
  type FieldScenario,
  type FortPiece,
  type FortRules,
  fortLimits,
  isWall,
  type PlayerNation,
  type ResourceId,
  structureKinds,
  type Troop,
} from "@atlas/shared";
import type { StrategyId } from "../strategies";
import type { FieldScenarioSquads, NamedSquads, OwnSquads } from "./api";
import {
  alongLine,
  cellAt,
  cellMiddle,
  cellSize,
  type FieldGrid,
  ground,
  nearestFree,
  prepareField,
  solid,
  wallReach,
} from "./grid";
import { approaches, type SideWay } from "./ground";
import { clamp, distance, div, type Point } from "./math";
import type { StructureSetup } from "./setup";
import type { FieldSide } from "./types";

/** The player's own castle: where its pieces may stand, and a sensible fort for those who do not want to draw. */

export type FortProblem = "outside" | "keep" | "taken" | "water" | "house" | "too-many" | "shape";

/** The same words on the server and in the editor. */
export const fortProblemWords: Record<FortProblem, string> = {
  outside: "Укріплення виходить за межі двору.",
  keep: "Тут стоїть сама твердиня.",
  taken: "Два укріплення на одному місці.",
  water: "На воді не збудуєш.",
  house: "Тут уже стоїть будинок, він і є стіною.",
  "too-many": "Забагато укріплень для такого двору.",
  shape: "Такого укріплення не буває.",
};

/** Where the enemy comes from, in words. */
export const fromSide: Record<CastleSide, string> = {
  north: "з півночі",
  east: "зі сходу",
  south: "з півдня",
  west: "із заходу",
};

/** The keep stands at the castle's place, or at the nearest open ground large enough for it. */
function keepSpot(map: Omit<FieldMap, "zones">, spot: Point, rules: FortRules): Point | null {
  const nowhere = { x: 0, y: 0, w: 0, h: 0, facing: 0 };
  const grid = prepareField({ ...map, zones: { attacker: nowhere, defender: nowhere } });
  // The attackers need a strip of open field between the edge and the walls.
  const rim = div(div(rules.cells * rules.step, 2) + 4000, cellSize);
  const wish = {
    x: clamp(spot.x, rim * cellSize, map.size - rim * cellSize),
    y: clamp(spot.y, rim * cellSize, map.size - rim * cellSize),
  };
  // Real houses stay where they are: the keep looks for a yard or a square of its size.
  const reach = Math.ceil((div(rules.keep, 2) + 400) / cellSize);
  const yard = (c: number) => {
    const [cx, cy] = [c % grid.n, div(c, grid.n)];
    if (cx < rim || cy < rim || cx > grid.n - rim || cy > grid.n - rim) return false;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const at = c + dy * grid.n + dx;
        if (solid(grid, at) || grid.ground[at] === ground.bridge) return false;
      }
    }
    return true;
  };
  return nearestFree(grid, wish, yard, 60);
}

/** Where somebody's castle stands and how it can be reached from every side. */
export interface CastleGround {
  castle: Point & { size: number };
  /** The side an army gets here from most easily: the horde takes it. Its zones are the usual ones. */
  side: CastleSide;
  zones: FieldMap["zones"];
  ways: Record<CastleSide, SideWay>;
  /** Where both armies line up when the besieger comes from a side; nothing where nobody can stand. */
  fronts: Partial<Record<CastleSide, FieldMap["zones"]>>;
}

/** Where the keep stands and where both sides of a siege line up. Null when no castle can stand on this field. */
export function castleGround(map: Omit<FieldMap, "zones">, spot: Point, rules: FortRules): CastleGround | null {
  const keep = keepSpot(map, spot, rules);
  if (!keep) return null;
  // Room between the widest wall and those who only line up; a keep in the very middle of a field must have it too.
  const all = approaches(map, keep, div(rules.cells * rules.step, 2) + 1500);
  const byFoot = all.filter((a) => a.way === "land" || a.way === "bridge");
  const [best] = byFoot.sort((a, b) => b.score - a.score);
  if (!best?.zone) return null;
  const reach = Math.max(3300, div(rules.keep, 2) + 200);
  const zonesOf = (attacker: FieldMap["zones"]["attacker"]): FieldMap["zones"] => ({
    attacker,
    defender: { x: keep.x, y: keep.y, w: reach, h: reach, facing: (attacker.facing + 8) % 16 },
  });
  return {
    castle: { x: keep.x, y: keep.y, size: rules.keep },
    side: best.side,
    zones: zonesOf(best.zone),
    ways: Object.fromEntries(all.map((a) => [a.side, a.way])) as CastleGround["ways"],
    fronts: Object.fromEntries(all.flatMap((a) => (a.zone ? [[a.side, zonesOf(a.zone)]] : []))),
  };
}

/** Where those who walk line up: the walls have to stop them from each of these places. The usual one comes first. */
export function walkersFrom({ side, ways, fronts }: Pick<CastleGround, "side" | "ways" | "fronts">): Point[] {
  const open = castleSides.filter((s) => ways[s] === "land" || ways[s] === "bridge");
  return [side, ...open.filter((s) => s !== side)].flatMap((s) => fronts[s]?.attacker ?? []);
}

/** Traits of those whom no river stops. */
const crossing: readonly string[] = ["flies", "swims"];
export const crossesWater = ({ traits }: Pick<Troop, "traits">): boolean => traits.some((t) => crossing.includes(t));

/** Whether an army may come from a side: over the water, only when enough of its squads fly or swim. */
export function mayCome(
  way: SideWay,
  squads: ReadonlyArray<{ troop: string }>,
  troops: Record<string, Troop>,
  rules: FortRules,
): boolean {
  if (way === "land" || way === "bridge") return true;
  if (way !== "water") return false;
  const able = squads.filter(({ troop }) => troops[troop] && crossesWater(troops[troop])).length;
  return able > 0 && able * 100 >= squads.length * rules.siege.crossShare;
}

const corner = (keep: Point, rules: FortRules, x: number, y: number): Point => ({
  x: keep.x + (x - div(rules.cells, 2)) * rules.step,
  y: keep.y + (y - div(rules.cells, 2)) * rules.step,
});

/** A piece as the engine wants it. */
export function pieceOnField(piece: FortPiece, keep: Point, rules: FortRules): StructureSetup {
  const { kind, x, y, dir } = piece;
  const a = corner(keep, rules, x, y);
  if (!isWall(kind)) {
    const half = div(rules.step, 2);
    return { kind, side: "defender", a: { x: a.x + half, y: a.y + half } };
  }
  return { kind, side: "defender", a, b: corner(keep, rules, x + (dir === "h" ? 1 : 0), y + (dir === "v" ? 1 : 0)) };
}

/** Pieces that stand; broken ones wait for repair. */
export const fortOnField = (pieces: readonly FortPiece[], keep: Point, rules: FortRules): StructureSetup[] =>
  pieces.filter((p) => !p.broken).map((p) => pieceOnField(p, keep, rules));

/** Two pieces cannot be in one place: one wall on a line, one thing in a cell. */
export const pieceKey = (p: Pick<FortPiece, "kind" | "x" | "y" | "dir">): string =>
  isWall(p.kind) ? `${p.x}:${p.y}:${p.dir}` : `${p.x}:${p.y}`;

const middleOf = (piece: FortPiece, keep: Point, rules: FortRules): Point => {
  const { a, b } = pieceOnField(piece, keep, rules);
  return b ? { x: div(a.x + b.x, 2), y: div(a.y + b.y, 2) } : a;
};

/** The yard at a level of its building: from which line of the square of cells to which. */
export function yardOf(rules: FortRules, level: number): { low: number; high: number } {
  const half = div(fortLimits(rules, level).yard, 2);
  const middle = div(rules.cells, 2);
  return { low: middle - half, high: middle + half };
}

/** The side of the castle a piece stands on. */
export function sideOfPiece({ kind, x, y, dir }: FortPiece, rules: FortRules): CastleSide {
  // From the keep to the middle of the piece, in halves of a cell.
  const wall = isWall(kind);
  const east = 2 * x + (wall && dir === "v" ? 0 : 1) - rules.cells;
  const south = 2 * y + (wall && dir === "h" ? 0 : 1) - rules.cells;
  if (Math.abs(east) > Math.abs(south)) return east < 0 ? "west" : "east";
  return south < 0 ? "north" : "south";
}

/** Whether one piece may stand where it is in a yard of this level, whatever else there is. Null means yes. */
export function pieceProblem(
  grid: FieldGrid,
  piece: FortPiece,
  keep: Point,
  rules: FortRules,
  level: number,
): FortProblem | null {
  const { kind, x, y, dir } = piece;
  const wall = isWall(kind);
  if (wall !== (dir !== undefined)) return "shape";
  const { low, high } = yardOf(rules, level);
  const [lastX, lastY] = [wall && dir === "v" ? high : high - 1, wall && dir === "h" ? high : high - 1];
  if (x < low || y < low || x > lastX || y > lastY) return "outside";
  const at = middleOf(piece, keep, rules);
  const reach = div(rules.keep, 2) + (wall ? 200 : 400);
  if (Math.abs(at.x - keep.x) < reach && Math.abs(at.y - keep.y) < reach) return "keep";
  if (at.x < 0 || at.y < 0 || at.x >= grid.map.size || at.y >= grid.map.size) return "outside";
  // A house is a wall already, and so is water. One that takes only a part of the line leaves a gap beside it.
  const under = grid.ground[cellAt(grid, at)];
  if (under !== ground.water && under !== ground.building) return null;
  if (wall && !lineShut(grid, pieceOnField(piece, keep, rules))) return null;
  return under === ground.water ? "water" : "house";
}

/** Whether houses and water stand along the whole of a line. */
function lineShut(grid: FieldGrid, { a, b = a }: StructureSetup): boolean {
  const steps = div(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)), div(cellSize, 2));
  return Array.from({ length: steps + 1 }, (_, i) => ({
    x: a.x + div((b.x - a.x) * i, steps),
    y: a.y + div((b.y - a.y) * i, steps),
  })).every((p) => {
    const under = grid.ground[cellAt(grid, p)];
    return under === ground.water || under === ground.building;
  });
}

/**
 * Whether the keep is walled in: nobody gets to it from where the enemy may line up without breaking something.
 * Houses and water are as good as a wall, a gate is a wall for a stranger.
 */
export function walledIn(
  grid: FieldGrid,
  pieces: readonly FortPiece[],
  keep: Point,
  enemies: readonly Point[],
  rules: FortRules,
): boolean {
  const { n } = grid;
  const seen = new Uint8Array(n * n);
  for (const { kind, a, b } of fortOnField(pieces, keep, rules)) {
    if (b && kind !== "moat") {
      alongLine(n, [a.x, a.y, b.x, b.y], wallReach, (c) => {
        seen[c] = 1;
      });
    }
  }
  // Right at the foot of the keep: a wall may stand only a little further away.
  const foot = div(rules.keep, 2) + wallReach;
  const way = enemies.flatMap((enemy) => {
    const from = nearestFree(grid, enemy, (c) => !solid(grid, c));
    return from ? [cellAt(grid, from)] : [];
  });
  for (let i = 0; i < way.length; i++) {
    const c = way[i] as number;
    const at = cellMiddle(grid, c);
    if (Math.max(Math.abs(at.x - keep.x), Math.abs(at.y - keep.y)) <= foot) return false;
    for (const next of [c - n, c + n, c % n > 0 ? c - 1 : -1, c % n < n - 1 ? c + 1 : -1]) {
      if (next < 0 || next >= n * n || seen[next] || solid(grid, next)) continue;
      seen[next] = 1;
      way.push(next);
    }
  }
  return true;
}

/** Squads of the garrison who are really at home, and how many fighters that takes. */
export function presentGarrison(garrison: OwnSquads, home: Army): { squads: OwnSquads; sent: Army } {
  const left = { ...home };
  const squads: OwnSquads = [];
  let sent: Army = {};
  for (const { troop, count } of garrison) {
    const n = Math.min(count, left[troop] ?? 0);
    if (n <= 0) continue;
    left[troop] = (left[troop] ?? 0) - n;
    squads.push({ troop, count: n });
    sent = addToArmy(sent, { [troop]: n });
  }
  return { squads, sent };
}

/** What is wrong with a whole fort; null when it may be built. */
export function fortProblem(
  grid: FieldGrid,
  pieces: readonly FortPiece[],
  keep: Point,
  rules: FortRules,
  level: number,
): { piece: FortPiece | null; problem: FortProblem } | null {
  const limits = fortLimits(rules, level);
  const seen = new Set<string>();
  const count: Partial<Record<FortPiece["kind"], number>> = {};
  for (const piece of pieces) {
    const problem = pieceProblem(grid, piece, keep, rules, level);
    if (problem) return { piece, problem };
    const key = pieceKey(piece);
    if (seen.has(key)) return { piece, problem: "taken" };
    seen.add(key);
    count[piece.kind] = (count[piece.kind] ?? 0) + 1;
    if ((count[piece.kind] as number) > limits[piece.kind]) return { piece, problem: "too-many" };
  }
  return null;
}

/**
 * A ready fort: a wall around the keep with a gate towards the enemy, towers at its corners, whichever of the sides
 * they come from. `enemies` are the places where they line up, the usual one first. What the limits do not allow
 * stays open in one stretch, where it is the longest way for all of them. Lines that houses already block are left to
 * the houses.
 */
export function readyFort(
  grid: FieldGrid,
  keep: Point,
  enemies: readonly Point[],
  rules: FortRules,
  level: number,
): FortPiece[] {
  const limits = fortLimits(rules, level);
  const half = div(rules.cells, 2);
  const ring = Math.min(limits.ring, div(limits.yard, 2));
  const [low, high] = [half - ring, half + ring];
  const fits = (p: FortPiece) => pieceProblem(grid, p, keep, rules, level) === null;
  const [usual = keep] = enemies;
  const from = (enemy: Point) => (p: FortPiece) => distance(middleOf(p, keep, rules), enemy);
  const nearest = (enemy: Point) => (a: FortPiece, b: FortPiece) =>
    from(enemy)(a) - from(enemy)(b) || a.x - b.x || a.y - b.y;
  // Round the keep, one line after another.
  const steps = Array.from({ length: 2 * ring }, (_, i) => i);
  const free = [
    ...steps.map((i): FortPiece => ({ kind: "fence", x: low + i, y: low, dir: "h" })),
    ...steps.map((i): FortPiece => ({ kind: "fence", x: high, y: low + i, dir: "v" })),
    ...steps.map((i): FortPiece => ({ kind: "fence", x: high - 1 - i, y: high, dir: "h" })),
    ...steps.map((i): FortPiece => ({ kind: "fence", x: low, y: high - 1 - i, dir: "v" })),
  ].filter(fits);
  // Gates where the wall is closest to the enemy, and the second one as far from the first as can be.
  const [first, ...rest] = [...free].sort(nearest(usual));
  const gates = [first, limits.gate > 1 ? rest.at(-1) : undefined].filter((p) => p !== undefined);
  const walls = leaveOpen(
    free,
    gates,
    Math.max(0, free.length - gates.length - limits.fence),
    (p) => Math.min(...enemies.map((enemy) => from(enemy)(p))),
    from(usual),
  );

  const towers: FortPiece[] = [];
  /** The first one stands towards the enemy, each next one as far from its like as it can: they cover one another. */
  const put = (kind: "archer-tower" | "cannon" | "trap", spots: Array<[number, number]>, most: number) => {
    const able = spots.map(([x, y]): FortPiece => ({ kind, x, y })).filter(fits);
    for (let i = 0; i < most; i++) {
      const like = towers.filter((t) => t.kind === kind);
      const apart = (p: FortPiece) => Math.min(...like.map((t) => (t.x - p.x) ** 2 + (t.y - p.y) ** 2));
      const [next] = able
        .filter((p) => !towers.some((t) => t.x === p.x && t.y === p.y))
        .sort((a, b) => (like.length > 0 ? apart(b) - apart(a) : 0) || nearest(usual)(a, b));
      if (next) towers.push(next);
    }
  };
  const inner: Array<[number, number]> = [];
  const outer: Array<[number, number]> = [];
  for (let y = low - 2; y <= high + 1; y++) {
    for (let x = low - 2; x <= high + 1; x++) {
      if (x < 0 || y < 0) continue;
      const inside = x >= low && x < high && y >= low && y < high;
      const edge = x === low || x === high - 1 || y === low || y === high - 1;
      if (inside && edge) inner.push([x, y]);
      if (x === low - 2 || x === high + 1 || y === low - 2 || y === high + 1) outer.push([x, y]);
    }
  }
  const corners = inner.filter(([x, y]) => (x === low || x === high - 1) && (y === low || y === high - 1));
  put("archer-tower", corners, limits["archer-tower"]);
  put("archer-tower", inner, limits["archer-tower"] - towers.length);
  put("cannon", inner, limits.cannon);
  put("trap", outer, limits.trap);
  return [...gates.map((g): FortPiece => ({ ...g, kind: "gate" })), ...walls, ...towers];
}

/** The ring without its gates and without `gap` pieces in a row: those that are the furthest from everybody. */
function leaveOpen(
  ring: readonly FortPiece[],
  gates: readonly FortPiece[],
  gap: number,
  far: (p: FortPiece) => number,
  farFromUsual: (p: FortPiece) => number,
): FortPiece[] {
  const n = ring.length;
  let best: { open: Set<FortPiece>; score: number; second: number } | null = null;
  for (let start = 0; start < n && gap > 0; start++) {
    const open = new Set<FortPiece>();
    for (let i = 0; i < n && open.size < gap; i++) {
      const piece = ring[(start + i) % n] as FortPiece;
      if (!gates.includes(piece)) open.add(piece);
    }
    const sumOf = (of: (p: FortPiece) => number) => [...open].reduce((sum, p) => sum + of(p), 0);
    const [score, second] = [sumOf(far), sumOf(farFromUsual)];
    if (!best || score > best.score || (score === best.score && second > best.second)) best = { open, score, second };
  }
  return ring.filter((p) => !gates.includes(p) && !best?.open.has(p));
}

// ---------------------------------------------------------------------------------------------------
// The bill

type Price = Partial<Record<ResourceId, number>>;

function priceOf(kind: FortPiece["kind"], count: number, percent: number, rules: FortRules): Price {
  const price = Object.entries(rules.cost[kind]).map(([r, n]) => [r, Math.trunc((n * count * percent) / 100)]);
  return Object.fromEntries(price.filter(([, n]) => n !== 0));
}

function sum(prices: readonly Price[]): Price {
  const all: Price = {};
  for (const price of prices) {
    for (const [r, n] of Object.entries(price) as Array<[ResourceId, number]>) all[r] = (all[r] ?? 0) + n;
  }
  return Object.fromEntries(Object.entries(all).filter(([, n]) => n !== 0));
}

/** What the pieces that stand have cost: all of it comes back when the castle moves to another place. */
export const fortWorth = (pieces: readonly FortPiece[], rules: FortRules): Price =>
  sum(pieces.filter((p) => !p.broken).map((p) => priceOf(p.kind, 1, 100, rules)));

/** What it takes to mend everything that is broken. */
export const repairPrice = (pieces: readonly FortPiece[], rules: FortRules): Price =>
  sum(
    structureKinds
      .map((k) => priceOf(k, pieces.filter((p) => p.broken && p.kind === k).length, 100, rules))
      .map(
        (price) =>
          Object.fromEntries(
            Object.entries(price).map(([r, n]) => [r, Math.ceil((n * rules.repairShare) / 100)]),
          ) as Price,
      ),
  );

/**
 * What changes when a fort is redrawn; in `pay` the player's money goes down with a minus. To move a piece
 * costs nothing, a new one is paid for, one taken down gives a part of its price back. Broken pieces stay
 * broken wherever they are moved, until they are mended.
 */
export function redrawFort(
  old: readonly FortPiece[],
  plan: readonly FortPiece[],
  rules: FortRules,
): { pieces: FortPiece[]; pay: Price } {
  const pieces: FortPiece[] = [];
  const bill: Price[] = [];
  for (const kind of structureKinds) {
    const [was, now] = [old.filter((p) => p.kind === kind), plan.filter((p) => p.kind === kind)];
    const broken = new Set(was.filter((p) => p.broken).map(pieceKey));
    const removed = Math.max(0, was.length - now.length);
    // Rubble is carted away first, and nobody pays for it.
    const stillBroken = Math.max(0, broken.size - removed);
    const sold = removed - (broken.size - stillBroken);
    bill.push(priceOf(kind, -Math.max(0, now.length - was.length), 100, rules));
    bill.push(priceOf(kind, sold, rules.refundShare, rules));
    const inPlace = now.filter((p) => broken.has(pieceKey(p)));
    const others = now.filter((p) => !broken.has(pieceKey(p)));
    [...inPlace, ...others].forEach(({ x, y, dir }, i) => {
      pieces.push({ kind, x, y, ...(dir ? { dir } : {}), ...(i < stillBroken ? { broken: true as const } : {}) });
    });
  }
  return { pieces, pay: sum(bill) };
}

// ---------------------------------------------------------------------------------------------------
// The battle at the walls

/** The last entry holds for all higher levels. */
const levelled = <T>(list: readonly T[], level: number): T => list[Math.min(list.length, Math.max(1, level)) - 1] as T;

/** Sides of a castle that water shuts, apart from the one the enemy comes from: nobody has to stand guard there. */
export const shutByWater = (ways: CastleGround["ways"], from: CastleSide | null = null): number =>
  castleSides.filter((side) => side !== from && (ways[side] === "water" || ways[side] === "river")).length;

/**
 * Townsfolk who take up arms, by nation and town hall. They cost nothing and never join anybody's army. Those who
 * would guard the sides that water has shut stand with the others.
 */
export function militiaOf(
  nation: PlayerNation,
  townHall: number,
  rules: FortRules,
  troops: Record<string, Troop>,
  shut: number,
): OwnSquads {
  const { militia, militiaSquads, militiaShare, waterSquads } = rules.garrison;
  const kinds = militia[nation] ?? [];
  if (kinds.length === 0) return [];
  return Array.from({ length: levelled(militiaSquads, townHall) + shut * waterSquads }, (_, i) => {
    const troop = kinds[i % kinds.length] as string;
    return { troop, count: Math.max(1, Math.round(((troops[troop]?.count ?? 1) * militiaShare) / 100)) };
  });
}

/** The defenders: a castellan leads, the militia is marked as nobody's own. */
function defenders({ nation, garrison, militia, bands = [] }: Stronghold, rules: FortRules) {
  const castellan = rules.garrison.castellans[nation];
  const nameless: FieldScenarioSquads = [...garrison, ...militia.map((m) => ({ ...m, temporary: true }))];
  // The largest crowd is the safest place to command from. Those with a name of their own keep it on their banner.
  const lead = nameless.reduce((best, s, i) => ((s.count ?? 0) > (nameless[best]?.count ?? 0) ? i : best), 0);
  const led = nameless.map((s, i) => (i === lead && castellan ? { ...s, hero: { id: "castellan", ...castellan } } : s));
  return [...led, ...bands];
}

/** Somebody's castle on its ground, with everybody and everything that defends it. */
export interface Stronghold {
  /** Of the field. */
  mapId: string;
  owner: string;
  nation: PlayerNation;
  castle: Point & { size: number };
  /** Level of the town hall: the keep on the field looks like it. */
  townHall: number;
  /** Where both armies line up: the besieger has come from one of the sides. */
  zones: FieldMap["zones"];
  pieces: readonly FortPiece[];
  garrison: OwnSquads;
  militia: OwnSquads;
  /** Named squads come to the walls only where nobody dies for good: at night, and to try the walls. */
  bands?: NamedSquads;
  doctrine: StrategyId;
}

/** A battle at the walls as a scenario: the same for a siege on the server and a drill on the player's screen. */
export function castleScenario(
  hold: Stronghold,
  about: { id: string; name: string; about: string; format: BattleFormatId; player: FieldSide },
  attacker: FieldScenario["attacker"],
  rules: FortRules,
): FieldScenario {
  return {
    ...about,
    map: hold.mapId,
    foeShare: 100,
    castle: { ...hold.castle, nation: hold.nation, hall: hold.townHall },
    zones: hold.zones,
    attacker,
    defender: {
      name: `Замок · ${hold.owner}`,
      doctrine: hold.doctrine,
      squads: defenders(hold, rules),
    },
    structures: fortOnField(hold.pieces, hold.castle, rules),
  };
}

/** Battles of the night go by this name: they are fought under the moon. */
export const nightId = "night";

/** The night horde at the walls. The owner sleeps, so both sides are led by their doctrine. */
export function nightScenario(
  hold: Stronghold,
  horde: FieldScenario["attacker"] & { name: string },
  format: BattleFormatId,
  rules: FortRules,
): FieldScenario {
  return castleScenario(
    hold,
    { id: nightId, name: horde.name, about: "Орда прийшла вночі. Замок тримається сам.", format, player: "defender" },
    horde,
    rules,
  );
}

/** The horde tries the player's own walls, before they are paid for. Nobody loses anything. */
export function drillScenario(
  hold: Stronghold,
  townHall: number,
  horde: FieldScenario["attacker"],
  rules: FortRules,
  troops: Record<string, Troop>,
): FieldScenario {
  // Their places are made for another field.
  const squads = horde.squads.map(({ at: _, ...s }) => s);
  return castleScenario(
    hold,
    {
      id: "drill",
      name: "Пробна облога",
      about: "Орда пробує твої стіни. Утрат і здобичі не буде.",
      format: rules.siege.drillFormat,
      player: "defender",
    },
    { ...horde, squads: enemyOfWorth(squads, troops, levelled(rules.siege.drillWorth, townHall)) },
    rules,
  );
}
