import { div } from "./math";
import type { FieldBattle, FieldSide, OpenBattle, Squad } from "./types";

/**
 * The film of a battle: how the field looked after every tick. Whoever comes back is shown what they have
 * missed instead of being told about it. Only what everybody could see is on it: no orders, no plans, no traps.
 */

const statuses = ["line", "fleeing", "gone", "dead"] as const satisfies ReadonlyArray<Squad["status"]>;

/** Place in decimetres, direction, hit points in thousandths, morale in points, status, moving, and the numbers of the squads it fights and shoots at (−1: nobody). */
type SquadShot = [number, number, number, number, number, number, 0 | 1, number, number];

export interface FieldFrame {
  tick: number;
  /** In the order of the battle's squads and structures, which never changes. */
  squads: SquadShot[];
  /** Hit points of walls and towers in percent. */
  walls: number[];
}

const share = (part: number, whole: number, of: number) => (part <= 0 ? 0 : Math.max(1, div(part * of, whole)));

export function shoot(battle: Pick<FieldBattle, "tick" | "squads" | "structures">): FieldFrame {
  const number = (id: string | null) => (id === null ? -1 : battle.squads.findIndex((s) => s.id === id));
  return {
    tick: battle.tick,
    squads: battle.squads.map((s) => [
      div(s.x, 10),
      div(s.y, 10),
      s.dir,
      share(s.hp, s.maxHp, 1000),
      div(s.morale, 100),
      statuses.indexOf(s.status),
      s.moving ? 1 : 0,
      number(s.fighting),
      number(s.shooting),
    ]),
    walls: battle.structures.map((t) => (t.kind === "trap" && t.spent ? -1 : share(t.hp, t.maxHp, 100))),
  };
}

/** Frames after the tick `since`; traps of the other side that have not gone off by now are cut out of them. */
export function filmFor(
  film: readonly FieldFrame[],
  battle: Pick<FieldBattle, "structures">,
  side: FieldSide,
  since: number,
): FieldFrame[] {
  const seen = battle.structures.map((t) => t.kind !== "trap" || t.side === side || t.spent);
  return film.filter((f) => f.tick > since).map((f) => ({ ...f, walls: f.walls.filter((_, i) => seen[i]) }));
}

/** The field as it was: today's view with everybody put back where they stood. */
export function frameView(view: OpenBattle, frame: FieldFrame): OpenBattle {
  const name = (n: number) => view.squads[n]?.id ?? null;
  return {
    ...view,
    tick: frame.tick,
    phase: "fight",
    winner: null,
    waiting: [],
    zones: [],
    squads: view.squads.map((s, i) => {
      const shot = frame.squads[i];
      if (!shot) return s;
      const [x, y, dir, hp, morale, status, moving, fighting, shooting] = shot;
      return {
        ...s,
        x: x * 10,
        y: y * 10,
        dir,
        hp: div(s.maxHp * hp, 1000),
        morale: morale * 100,
        status: statuses[status] ?? "line",
        moving: moving === 1,
        fighting: name(fighting),
        shooting: name(shooting),
        chasing: null,
        breaking: null,
        order: { kind: "none" },
        way: [],
        wayTo: null,
      };
    }),
    structures: view.structures.map((t, i) => {
      const left = frame.walls[i];
      if (left === undefined) return t;
      return { ...t, hp: left < 0 ? t.hp : div(t.maxHp * left, 100), spent: left < 0, target: null };
    }),
  };
}
