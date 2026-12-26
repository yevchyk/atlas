import type { BattleFormatId, FieldMap, SquadBand, StructureKind } from "@atlas/shared";
import { createRng } from "@atlas/shared";
import type { StrategyId } from "../strategies";
import { type FieldGrid, nearestFree, solid } from "./grid";
import { manWalls } from "./manning";
import { ahead, distance, type Point } from "./math";
import {
  type FieldBattle,
  type FieldContext,
  type FieldSide,
  type FieldStructure,
  fieldSides,
  type OpenBattle,
  type Squad,
  type SquadHero,
  type Stance,
} from "./types";

export interface SquadSetup {
  id?: string;
  troop: string;
  /** Fighters alive now; a full squad by default. */
  count?: number;
  temporary?: boolean;
  hero?: SquadHero;
  /** The squad has a name of its own. */
  band?: SquadBand;
  /** A place chosen by the player; the engine lines up the rest. */
  at?: Point & { dir?: number };
}

export interface StructureSetup {
  kind: StructureKind;
  side: FieldSide;
  a: Point;
  b?: Point;
}

export interface FieldSetup {
  id: string;
  seed: number;
  format: BattleFormatId;
  attacker: { doctrine: StrategyId; squads: SquadSetup[] };
  defender: { doctrine: StrategyId; squads: SquadSetup[] };
  structures?: StructureSetup[];
  /** The defenders hold a castle: they wait for the enemy, and time is on their side. By default, when it has walls. */
  siege?: boolean;
  /** The keep of that castle: its people stand before it and behind their walls. */
  castle?: Point & { size: number };
}

export const stanceOfDoctrine = (doctrine: StrategyId): Stance =>
  doctrine === "aggressive" || doctrine === "focus-strongest" ? "attack" : "defend";

/** Rows of a battle line: foot in front, shooters behind, riders on the wings. */
const rowOf: Record<string, number> = {
  spears: 0,
  infantry: 0,
  monster: 0,
  swarm: 0,
  cavalry: 1,
  flyer: 2,
  ranged: 1,
  support: 2,
};

/** Places a side's squads in its zone. Squads with a place of their own stay there. */
export function lineUp(
  grid: FieldGrid,
  zone: FieldMap["zones"]["attacker"],
  squads: readonly SquadSetup[],
  context: FieldContext,
): Array<Point & { dir: number }> {
  const gap = context.rules.body.gap + 450;
  const taken: Point[] = squads.flatMap((s) => (s.at ? [s.at] : []));
  const free = (p: Point) => taken.every((t) => distance(t, p) >= context.rules.body.gap);
  const classOf = (s: SquadSetup) => context.troops[s.troop]?.class ?? "infantry";
  const rows = [0, 1, 2].map((r) => squads.filter((s) => !s.at && rowOf[classOf(s)] === r && classOf(s) !== "cavalry"));
  const riders = squads.filter((s) => !s.at && classOf(s) === "cavalry");
  // Riders stand at the ends of the first row.
  riders.forEach((r, i) => {
    const front = rows[0] as SquadSetup[];
    if (i % 2) front.push(r);
    else front.unshift(r);
  });
  const right = (zone.facing + 4) % 16;
  const places = new Map<SquadSetup, Point & { dir: number }>();
  rows.forEach((row, r) => {
    row.forEach((s, i) => {
      const along = (i - (row.length - 1) / 2) * gap;
      const start = ahead(ahead({ x: zone.x, y: zone.y }, zone.facing, -r * 1300 + 900), right, Math.trunc(along));
      let spot: Point | null = null;
      // Step back row by row until there is open ground without a friend on it.
      for (let back = 0; back < 8 && !spot; back++) {
        for (const side of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
          const p = nearestFree(
            grid,
            ahead(ahead(start, zone.facing, -back * 900), right, side * 700),
            (c) => !solid(grid, c) && (grid.room[c] as number) > 1,
            4,
          );
          if (p && free(p)) {
            spot = p;
            break;
          }
        }
      }
      const at = spot ?? start;
      taken.push(at);
      places.set(s, { ...at, dir: zone.facing });
    });
  });
  return squads.map((s) =>
    s.at
      ? { x: s.at.x, y: s.at.y, dir: s.at.dir ?? zone.facing }
      : (places.get(s) ?? { x: zone.x, y: zone.y, dir: zone.facing }),
  );
}

export function createFieldBattle(setup: FieldSetup, grid: FieldGrid, context: FieldContext): FieldBattle {
  const { rules, troops } = context;
  const squads: Squad[] = [];
  for (const side of fieldSides) {
    const { doctrine, squads: list } = setup[side];
    const { zones } = grid.map;
    const places =
      setup.castle && side === "defender"
        ? manWalls(grid, setup.castle, zones, list, setup.structures ?? [], context)
        : lineUp(grid, zones[side], list, context);
    list.forEach((s, i) => {
      const troop = troops[s.troop];
      if (!troop) throw new Error(`unknown troop "${s.troop}"`);
      const at = places[i] as Point & { dir: number };
      // A small squad is whole when nobody of it has fallen.
      const maxHp = Math.min(troop.count, s.count ?? troop.count) * troop.hp * 100;
      squads.push({
        id: s.id ?? `${side === "attacker" ? "a" : "d"}${i + 1}`,
        side,
        troop: troop.id,
        name: s.band?.name ?? troop.name,
        temporary: s.temporary ?? false,
        hero: s.hero ?? null,
        x: at.x,
        y: at.y,
        dir: at.dir,
        hp: maxHp,
        maxHp,
        morale: rules.morale.full * 100,
        status: "line",
        stance: stanceOfDoctrine(doctrine),
        order: { kind: "none" },
        post: { x: at.x, y: at.y },
        condition: null,
        effects: [],
        fighting: null,
        chasing: null,
        shooting: null,
        breaking: null,
        runUp: 0,
        moving: false,
        way: [],
        wayTo: null,
        wayTick: 0,
        kills: 0,
        fledAt: 0,
        ...(s.band ? { band: s.band } : {}),
        deeds: { bridge: 0, flank: 0, breaches: 0, monsters: 0, charges: 0, shot: 0, lowest: rules.morale.full * 100 },
      });
    });
  }
  const structures = (setup.structures ?? []).map((s, i): FieldStructure => {
    const rule = rules.structures[s.kind] as { hp?: number };
    const hp = (rule.hp ?? 1) * 100;
    return {
      id: `s${i + 1}`,
      side: s.side,
      kind: s.kind,
      a: { ...s.a },
      b: { ...(s.b ?? s.a) },
      hp,
      maxHp: hp,
      spent: false,
      target: null,
    };
  });
  const sideState = (side: FieldSide) => {
    const own = squads.filter((s) => s.side === side);
    const cap = own.some((s) => s.hero) ? rules.command.cap : rules.command.leaderCap;
    return {
      doctrine: setup[side].doctrine,
      points: Math.min(cap, rules.command.start),
      cap,
      mana: Math.min(rules.mana.cap, rules.mana.start + own.reduce((sum, s) => sum + (s.hero?.mana ?? 0), 0)),
      squads: own.length,
      spent: 0,
    };
  };
  return {
    id: setup.id,
    map: grid.map.id,
    format: setup.format,
    tick: 0,
    phase: "deploy",
    winner: null,
    squads,
    structures,
    zones: [],
    sides: { attacker: sideState("attacker"), defender: sideState("defender") },
    waiting: [],
    rng: createRng(setup.seed).state(),
    siege: setup.siege ?? structures.length > 0,
  };
}

/** The doctrine is chosen before the battle; every squad of the side takes its stance. */
export function setDoctrine(battle: OpenBattle, side: FieldSide, doctrine: StrategyId): void {
  battle.sides[side].doctrine = doctrine;
  for (const s of battle.squads) if (s.side === side) s.stance = stanceOfDoctrine(doctrine);
}

/** Moves a squad before the battle: free, but only inside the own zone and on open ground. */
export function deploy(battle: OpenBattle, grid: FieldGrid, id: string, at: Point, dir?: number): boolean {
  const squad = battle.squads.find((s) => s.id === id);
  if (battle.phase !== "deploy" || !squad) return false;
  const zone = grid.map.zones[squad.side];
  if (Math.abs(at.x - zone.x) > zone.w || Math.abs(at.y - zone.y) > zone.h) return false;
  const spot = nearestFree(grid, at, (c) => !solid(grid, c) && (grid.room[c] as number) > 1, 5);
  if (!spot) return false;
  squad.x = spot.x;
  squad.y = spot.y;
  squad.post = { ...spot };
  if (dir !== undefined) squad.dir = dir;
  return true;
}
