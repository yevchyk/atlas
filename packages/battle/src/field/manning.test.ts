import type { FieldMap, FortPiece } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { stepField } from "./engine";
import { fortOnField, militiaOf, nightScenario, readyFort } from "./fort";
import { distance } from "./math";
import { startScenario } from "./scenario";
import { cityMap, context, half, plain, ring, rules, stand } from "./test-yard";
import { rehearse } from "./watch";
import { stepsAlong, wayToKeep } from "./way";

const { troops } = context;
const militia = militiaOf("kniazivstvo", 1, rules, troops);
/** A night at a castle: `pieces` around it, nobody but the townsfolk on its walls. */
const nightAt = (map: FieldMap, pieces: readonly FortPiece[], squads: Array<{ troop: string; count?: number }>) => {
  const { castle, zones } = stand(map);
  const hold = { mapId: map.id, owner: "Проба", nation: "kniazivstvo" as const, townHall: 1, castle, zones };
  return nightScenario(
    { ...hold, pieces, garrison: [], militia, doctrine: "defensive" },
    { name: "Орда", doctrine: "aggressive", squads },
    "quick",
    rules,
  );
};
const start = (map: FieldMap, pieces: readonly FortPiece[], squads: Array<{ troop: string; count?: number }>) =>
  startScenario(map, nightAt(map, pieces, squads), context, "night", 7);
const wolves = [{ troop: "wolf", count: 30 }];
const played = (work: Generator<undefined, number, undefined>) => {
  let step = work.next();
  while (!step.done) step = work.next();
  return step.value;
};

describe("the way of the enemy to a castle", () => {
  const yard = stand(plain());
  const { castle, zones, grid } = yard;
  const way = (pieces: readonly FortPiece[]) =>
    stepsAlong(wayToKeep(grid, zones.attacker, castle, fortOnField(pieces, castle, rules)));
  const long = (points: ReturnType<typeof way>) =>
    points.reduce((sum, p, i) => sum + (i > 0 ? distance(p, points[i - 1] ?? p) : 0), 0);
  const closed = ring(half - 2, half + 2);
  /** The side of the ring the enemy comes to. */
  const near = (p: FortPiece) => distance(fortOnField([p], castle, rules)[0]?.a ?? castle, zones.attacker);
  const first = [...closed].sort((a, b) => near(a) - near(b))[0] as FortPiece;

  it("is straight while nothing stands in it, and leads round a short wall", () => {
    const open = way([]);
    expect(long(open)).toBeLessThan(distance(zones.attacker, castle) * 1.1);
    const short = [...closed].sort((a, b) => near(a) - near(b)).slice(0, 2);
    const middles = fortOnField(short, castle, rules).map(({ a, b = a }) => ({
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
    }));
    /** How close a way comes to the walls. */
    const passes = (line: readonly { x: number; y: number }[]) =>
      Math.min(...line.flatMap((p) => middles.map((m) => distance(p, m))));
    expect(passes(open)).toBeLessThan(rules.step / 2);
    expect(passes(way(short))).toBeGreaterThan(rules.step / 2);
  });

  it("goes through the gate of a wall that is closed", () => {
    const gate: FortPiece = { ...first, kind: "gate" };
    const { a, b = a } = fortOnField([gate], castle, rules)[0] ?? { a: castle };
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const points = way(closed.map((p) => (p === first ? gate : p)));
    expect(Math.min(...points.map((p) => distance(p, middle)))).toBeLessThan(rules.step / 2);
  });

  it("is where the ready fort has its traps", () => {
    for (const map of [plain(), cityMap()]) {
      const { castle: keep, zones: at, grid: ground } = stand(map);
      const fort = readyFort(ground, keep, at.attacker, rules, 1);
      const points = stepsAlong(wayToKeep(ground, at.attacker, keep, fortOnField(fort, keep, rules)));
      const traps = fortOnField(fort, keep, rules).filter((p) => p.kind === "trap");
      expect(traps).toHaveLength(2);
      const off = traps.map(({ a }) => Math.min(...points.map((p) => distance(p, a))));
      expect(Math.min(...off)).toBeLessThan(context.rules.structures.trap.radius);
    }
  });
});

describe("the people of a castle", () => {
  it("wait on the enemy's side: the foot before the shooters, the shooters with a view", () => {
    for (const map of [plain(), cityMap()]) {
      const { castle, zones } = stand(map);
      const { battle, grid } = start(map, [], wolves);
      const [foot, bow] = ["druzhynnyk", "luchnytsia"].map((troop) => battle.squads.find((s) => s.troop === troop));
      if (!foot || !bow) throw new Error("no militia");
      const comes = stepsAlong(wayToKeep(grid, zones.attacker, castle, [])).find((p) => distance(p, castle) <= 4000);
      if (!comes) throw new Error("no way");
      expect(distance(foot, comes)).toBeLessThan(distance(castle, comes));
      expect(distance(foot, comes)).toBeLessThan(distance(bow, comes));
      expect(distance(bow, comes)).toBeLessThanOrEqual(context.rules.range.bow);
      expect(distance(foot, bow)).toBeGreaterThanOrEqual(context.rules.body.gap);
    }
  });

  it("stand behind their own fence and stay there while it holds", () => {
    const map = plain();
    const { castle } = stand(map);
    const { battle, grid } = start(map, ring(half - 2, half + 2), wolves);
    const own = battle.squads.filter((s) => s.side === "defender");
    const inside = () =>
      own.every((s) => Math.max(Math.abs(s.x - castle.x), Math.abs(s.y - castle.y)) < 2 * rules.step);
    expect(inside()).toBe(true);
    const whole = () => battle.structures.every((t) => t.hp > 0);
    for (let i = 0; i < 60 && battle.phase !== "over" && whole(); i++) {
      stepField(battle, grid, context);
      expect(inside()).toBe(true);
    }
    // The wolves have reached the wall, and the shooters have not been idle.
    expect(battle.structures.some((t) => (t.work ?? 0) > 0)).toBe(true);
    expect(battle.squads.find((s) => s.side === "attacker")?.hp).toBeLessThan(
      battle.squads.find((s) => s.side === "attacker")?.maxHp ?? 0,
    );
  });

  it("frighten whoever wades through their moat", () => {
    const map = plain();
    const { battle, grid } = start(
      map,
      [{ kind: "moat", x: half, y: half - 3, dir: "h" }],
      [{ troop: "bear", count: 6 }],
    );
    const [beast, ditch] = [battle.squads.find((s) => s.side === "attacker"), battle.structures[0]];
    if (!beast || !ditch) throw new Error("nobody to wade");
    [beast.x, beast.y] = [ditch.a.x + rules.step / 2, ditch.a.y];
    const before = beast.morale;
    stepField(battle, grid, context);
    expect(beast.morale).toBeLessThan(before);
    expect(ditch.work).toBe(1);
  });

  it("hold a night behind the ready walls that they lose without them", () => {
    const map = cityMap();
    const { castle, zones, grid } = stand(map);
    const horde = [
      { troop: "wolf", count: 34 },
      { troop: "pes", count: 40 },
      { troop: "rats", count: 66 },
    ];
    const held = (pieces: readonly FortPiece[]) => played(rehearse(map, nightAt(map, pieces, horde), context, 3));
    expect(held([])).toBe(0);
    expect(held(readyFort(grid, castle, zones.attacker, rules, 1))).toBe(3);
  });
});
