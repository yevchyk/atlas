import {
  type Army,
  addToArmy,
  type BattleFormatId,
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
import { approach } from "./ground";
import { clamp, distance, div, type Point } from "./math";
import type { StructureSetup } from "./setup";
import type { FieldSide } from "./types";
import { stepsAlong, wayToKeep } from "./way";

/** The player's own castle: where its pieces may stand, and a sensible fort for those who do not want to draw. */

export type FortProblem = "outside" | "keep" | "taken" | "water" | "house" | "too-many" | "shape";

/** The same words on the server and in the editor. */
export const fortProblemWords: Record<FortProblem, string> = {
  outside: "Укріплення виходить за межі двору.",
  keep: "Тут стоїть сама твердиня.",
  taken: "Два укріплення на одному місці.",
  water: "На воді не збудуєш.",
  house: "Тут уже стоїть будинок, він і є стіною.",
  "too-many": "Забагато укріплень для такої ратуші.",
  shape: "Такого укріплення не буває.",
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

/** Where the keep stands and where both sides of a siege line up. Null when no castle can stand on this field. */
export function castleGround(
  map: Omit<FieldMap, "zones">,
  spot: Point,
  rules: FortRules,
): { castle: Point & { size: number }; zones: FieldMap["zones"] } | null {
  const keep = keepSpot(map, spot, rules);
  // Room between the widest wall and those who only line up; a keep in the very middle of a field must have it too.
  const attacker = keep && approach(map, keep, div(rules.cells * rules.step, 2) + 1500);
  if (!keep || !attacker) return null;
  const reach = Math.max(3300, div(rules.keep, 2) + 200);
  return {
    castle: { x: keep.x, y: keep.y, size: rules.keep },
    zones: { attacker, defender: { x: keep.x, y: keep.y, w: reach, h: reach, facing: (attacker.facing + 8) % 16 } },
  };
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

/** Somebody squeezes through past the corner of a house when so many squares of a line are open ground. */
const SLIT = 2;

/** Whether one piece may stand where it is, whatever else there is. Null means yes. */
export function pieceProblem(grid: FieldGrid, piece: FortPiece, keep: Point, rules: FortRules): FortProblem | null {
  const { kind, x, y, dir } = piece;
  const wall = isWall(kind);
  if (wall !== (dir !== undefined)) return "shape";
  const last = rules.cells - 1;
  if (x > (wall && dir === "v" ? rules.cells : last) || y > (wall && dir === "h" ? rules.cells : last))
    return "outside";
  const at = middleOf(piece, keep, rules);
  const reach = div(rules.keep, 2) + (wall ? 200 : 400);
  if (Math.abs(at.x - keep.x) < reach && Math.abs(at.y - keep.y) < reach) return "keep";
  if (at.x < 0 || at.y < 0 || at.x >= grid.map.size || at.y >= grid.map.size) return "outside";
  const under = grid.ground[cellAt(grid, at)];
  if (under !== ground.water && under !== ground.building) return null;
  if (wall) {
    const { a, b = a } = pieceOnField(piece, keep, rules);
    let open = 0;
    alongLine(grid.n, [a.x, a.y, b.x, b.y], wallReach, (c) => {
      if (!solid(grid, c)) open += 1;
    });
    if (open >= SLIT) return null;
  }
  // A house is a wall already.
  return under === ground.water ? "water" : "house";
}

/**
 * Whether the keep is walled in: nobody gets to it from where the enemy lines up without breaking something.
 * Houses and water are as good as a wall, a gate is a wall for a stranger.
 */
export function walledIn(
  grid: FieldGrid,
  pieces: readonly FortPiece[],
  keep: Point,
  enemy: Point,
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
  const from = nearestFree(grid, enemy, (c) => !solid(grid, c));
  if (!from) return true;
  // Right at the foot of the keep: a wall may stand only a little further away.
  const foot = div(rules.keep, 2) + wallReach;
  const way = [cellAt(grid, from)];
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
  townHall: number,
): { piece: FortPiece | null; problem: FortProblem } | null {
  const limits = fortLimits(rules, townHall);
  const seen = new Set<string>();
  const count: Partial<Record<FortPiece["kind"], number>> = {};
  for (const piece of pieces) {
    const problem = pieceProblem(grid, piece, keep, rules);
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
 * A ready fort: a wall around the keep with a gate on the way the enemy comes, towers at its corners and traps on
 * that way. What the limits do not allow stays open on the far side. Lines that houses already block are left to
 * the houses.
 */
export function readyFort(
  grid: FieldGrid,
  keep: Point,
  attackers: Point,
  rules: FortRules,
  townHall: number,
): FortPiece[] {
  const limits = fortLimits(rules, townHall);
  const half = div(rules.cells, 2);
  const ring = Math.min(limits.ring, half);
  const [low, high] = [half - ring, half + ring];
  const lines: FortPiece[] = [];
  for (let i = low; i < high; i++) {
    lines.push({ kind: "fence", x: i, y: low, dir: "h" }, { kind: "fence", x: i, y: high, dir: "h" });
    lines.push({ kind: "fence", x: low, y: i, dir: "v" }, { kind: "fence", x: high, y: i, dir: "v" });
  }
  // Streets lead the enemy round the houses, so it seldom comes straight from where it lined up.
  const way = stepsAlong(wayToKeep(grid, attackers, { ...keep, size: rules.keep }, []));
  const comes = way.find((p) => distance(p, keep) <= (ring + 2) * rules.step) ?? attackers;
  const far = (p: FortPiece) => distance(middleOf(p, keep, rules), comes);
  const nearest = (a: FortPiece, b: FortPiece) => far(a) - far(b) || a.x - b.x || a.y - b.y;
  const free = lines.filter((p) => pieceProblem(grid, p, keep, rules) === null).sort(nearest);
  // Gates where the wall is closest to the enemy, and the second one as far from the first as can be.
  const gates: FortPiece[] = [];
  const first = free[0];
  if (first && limits.gate > 0) gates.push({ ...first, kind: "gate" });
  if (first && limits.gate > 1) gates.push({ ...(free.at(-1) as FortPiece), kind: "gate" });
  const taken = new Set(gates.map(pieceKey));
  const walls = [...gates, ...free.filter((p) => !taken.has(pieceKey(p))).slice(0, limits.fence)];

  const towers: FortPiece[] = [];
  const put = (
    kind: "archer-tower" | "cannon" | "trap",
    spots: Array<[number, number]>,
    most: number,
    better: (a: FortPiece, b: FortPiece) => number = nearest,
  ) => {
    const able = spots
      .map(([x, y]): FortPiece => ({ kind, x, y }))
      .filter((p) => pieceProblem(grid, p, keep, rules) === null)
      .filter((p) => !towers.some((t) => t.x === p.x && t.y === p.y))
      .sort(better);
    towers.push(...able.slice(0, most));
  };
  const inner: Array<[number, number]> = [];
  const outer: Array<[number, number]> = [];
  for (let y = 0; y < rules.cells; y++) {
    for (let x = 0; x < rules.cells; x++) {
      const inside = x >= low && x < high && y >= low && y < high;
      const edge = x === low || x === high - 1 || y === low || y === high - 1;
      if (inside && edge) inner.push([x, y]);
      if (x < low - 1 || x > high || y < low - 1 || y > high) outer.push([x, y]);
    }
  }
  // A trap waits right under their feet, as close to the walls as it may lie.
  const storm = stepsAlong(wayToKeep(grid, attackers, { ...keep, size: rules.keep }, fortOnField(walls, keep, rules)));
  const offWay = (p: FortPiece) => {
    const at = middleOf(p, keep, rules);
    return div(Math.min(...storm.map((q) => distance(q, at))), rules.step);
  };
  const corners = inner.filter(([x, y]) => (x === low || x === high - 1) && (y === low || y === high - 1));
  put("archer-tower", corners, limits["archer-tower"]);
  put("archer-tower", inner, limits["archer-tower"] - towers.length);
  put("cannon", inner, limits.cannon);
  put("trap", outer, limits.trap, (a, b) => offWay(a) - offWay(b) || nearest(a, b));
  return [...walls, ...towers];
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

/** Townsfolk who take up arms, by nation and town hall. They cost nothing and never join anybody's army. */
export function militiaOf(
  nation: PlayerNation,
  townHall: number,
  rules: FortRules,
  troops: Record<string, Troop>,
): OwnSquads {
  const { militia, militiaSquads, militiaShare } = rules.garrison;
  return (militia[nation] ?? []).slice(0, levelled(militiaSquads, townHall)).map((troop) => ({
    troop,
    count: Math.max(1, Math.round(((troops[troop]?.count ?? 1) * militiaShare) / 100)),
  }));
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
