import type { FieldMap } from "@atlas/shared";
import { cellAt, type FieldGrid, lineIsFree, sees, solid } from "./grid";
import { distance, div, facing, type Point } from "./math";
import type { SquadSetup, StructureSetup } from "./setup";
import type { FieldContext } from "./types";
import { stepsAlong, underWall, wayToKeep } from "./way";

/** Where the people of a castle wait for the enemy. */

/** Squares of the yard that are tried, centimetres apart. */
const STEP = 300;
/** To stand on the wrong side of the own fence is as bad as so many centimetres away from the best place. */
const SHUT_OUT = 4000;
/** And so is a place from which a shooter sees nothing of the way. */
const BLIND = 3000;
/** The foot meets the enemy so far from the walls of the keep: behind it there is room for the shooters. */
const FRONT = 1500;
/** What the shooters look at: the way from here to there, centimetres from the keep. */
const VIEW = { from: 2400, to: 7000 };

type Duty = "foot" | "bow" | "rider" | "rear" | "wing";
const dutyOf: Record<string, Duty> = { ranged: "bow", cavalry: "rider", support: "rear", flyer: "wing" };
/** Those who meet the enemy choose first. */
const order: readonly Duty[] = ["foot", "bow", "rider", "rear", "wing"];

interface Spot extends Point {
  /** On the keep's side of the own walls. */
  inside: boolean;
  /** Of a hundred: how much of the enemy's way is hidden from here. */
  blind: number;
  /** How far out along that way it lies, centimetres. */
  out: number;
}

/**
 * Where the defenders of a castle wait: the foot on the way the enemy will come, behind the walls where there are
 * any; shooters behind the foot, where they see that way; riders beside them, and everybody else at the back.
 */
export function manWalls(
  grid: FieldGrid,
  keep: Point & { size: number },
  zones: FieldMap["zones"],
  squads: readonly SquadSetup[],
  walls: readonly StructureSetup[],
  context: FieldContext,
): Array<Point & { dir: number }> {
  const walled = new Set<number>();
  for (const wall of walls)
    if (wall.kind === "fence" || wall.kind === "gate") underWall(grid, wall, (c) => walled.add(c));
  const inside = (p: Point) => lineIsFree(grid, p, keep, (c) => !walled.has(c));

  /** From the keep to where they come from, with the length of the way so far. */
  let gone = 0;
  const way = stepsAlong(wayToKeep(grid, zones.attacker, keep, walls))
    .reverse()
    .map((p, i, all) => {
      gone += distance(p, all[i - 1] ?? p);
      return { ...p, out: gone };
    });
  const foot = { x: keep.x, y: keep.y, out: 0 };
  const view = way.filter((p) => distance(p, keep) >= VIEW.from && distance(p, keep) <= VIEW.to);
  /** Here the blow is met. */
  const front = way.filter((p) => distance(p, keep) <= div(keep.size, 2) + FRONT && inside(p)).at(-1) ?? way[0] ?? foot;
  const nearest = (p: Point) =>
    way.reduce((best, q) => (distance(p, q) < distance(p, best) ? q : best), way[0] ?? foot);

  const spots: Spot[] = [];
  const { w, h } = zones.defender;
  for (let y = keep.y - h; y <= keep.y + h; y += STEP) {
    for (let x = keep.x - w; x <= keep.x + w; x += STEP) {
      const p = { x, y };
      const cell = cellAt(grid, p);
      if (solid(grid, cell) || (grid.room[cell] as number) <= 1 || walled.has(cell)) continue;
      const hidden = view.filter((q) => !sees(grid, p, q)).length;
      const blind = div(hidden * 100, Math.max(1, view.length));
      spots.push({ ...p, inside: inside(p), blind, out: nearest(p).out });
    }
  }
  /** How far a place is from the one a squad would like, centimetres. */
  const miss = (duty: Duty, s: Spot): number => {
    const shut = s.inside || duty === "wing" ? 0 : SHUT_OUT;
    const toFront = distance(s, front);
    /** Nobody stands further out than so many centimetres behind the foot. */
    const ahead = (behind: number) => 2 * Math.max(0, s.out - front.out + behind);
    switch (duty) {
      case "foot":
        return shut + toFront;
      case "bow":
        return shut + div(s.blind * BLIND, 100) + toFront + ahead(600);
      case "rider":
        return shut + Math.abs(toFront - 1800) + ahead(0);
      default:
        return shut + distance(s, keep) + ahead(1500);
    }
  };
  const taken: Point[] = squads.flatMap((s) => (s.at ? [s.at] : []));
  const places = new Map<SquadSetup, Point>();
  const duty = (s: SquadSetup): Duty => dutyOf[context.troops[s.troop]?.class ?? ""] ?? "foot";
  for (const who of order) {
    for (const squad of squads) {
      if (squad.at || duty(squad) !== who) continue;
      let best: Spot | null = null;
      let least = Number.POSITIVE_INFINITY;
      // A yard full of people: shoulder to shoulder is better than nowhere.
      for (const gap of [context.rules.body.gap, 600, 0]) {
        for (const spot of spots) {
          if (gap > 0 && taken.some((t) => distance(t, spot) < gap)) continue;
          const far = miss(who, spot);
          if (far < least) [best, least] = [spot, far];
        }
        if (best) break;
      }
      const p = best ?? keep;
      taken.push(p);
      places.set(squad, { x: p.x, y: p.y });
    }
  }
  const threat = view[0] ?? zones.attacker;
  return squads.map((s) => {
    const { x, y } = s.at ?? (places.get(s) as Point);
    return { x, y, dir: s.at?.dir ?? facing(threat.x - x, threat.y - y) };
  });
}
