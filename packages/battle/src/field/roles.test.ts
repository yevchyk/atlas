import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type FieldMap,
  type FieldRules,
  fieldRulesSchema,
  type Skill,
  type Troop,
  type TroopTraitId,
  troopSchema,
} from "@atlas/shared";
import { describe, expect, it } from "vitest";
import {
  createFieldBattle,
  effectPower,
  type FieldBattle,
  type FieldContext,
  type FieldEvent,
  type FieldGrid,
  giveOrder,
  orderProblem,
  playField,
  prepareField,
  type Squad,
  type SquadSetup,
  skillRests,
  stepField,
} from "../field";

const content = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../content/battle");
const game = fieldRulesSchema.parse(JSON.parse(readFileSync(join(content, "field.json"), "utf8")));
const skill = (more: Partial<Skill>): Skill => ({
  name: "Проба",
  about: "Проба.",
  when: "fight",
  ticks: 3,
  rest: 5,
  reach: 0,
  ...more,
});
/** The rules of the game with skills of the test, and without chance in a blow. */
const rules: FieldRules = {
  ...game,
  damage: { ...game.damage, spread: 0 },
  skills: {
    harder: skill({ own: { harder: 100 } }),
    blow: skill({ ticks: 0, blow: 300 }),
    circle: skill({ ticks: 0, blow: 100, reach: 2500 }),
    scare: skill({ ticks: 0, fright: 30, reach: 2500 }),
    mend: skill({ ticks: 0, mend: 20, when: "hurt" }),
    slow: skill({ foes: { slower: 100, weaker: 50 } }),
    proof: skill({ own: { shotproof: 100 }, when: "shot-at" }),
    cheer: skill({ friends: { harder: 30 }, reach: 3000 }),
  },
};
const plain = (id: string, more: Partial<Troop> = {}): Troop =>
  troopSchema.parse({
    id,
    name: id,
    model: "kozak",
    class: "infantry",
    attack: "melee",
    count: 40,
    points: 300,
    hp: 50,
    power: 5,
    defense: 3,
    speed: 5,
    ...more,
  });
const gunShot = { range: 11000, least: 1500, every: 4, radius: 0, high: false, walls: 300 };
const list: Troop[] = [
  plain("foot"),
  plain("horse", { class: "cavalry" }),
  plain("bird", { class: "flyer", traits: ["flies"] }),
  plain("iron", { defense: 12 }),
  plain("bow", { class: "ranged", attack: "ranged" }),
  plain("gun", { class: "artillery", attack: "ranged", count: 3, power: 60, speed: 1, shot: gunShot }),
  plain("mortar", {
    class: "artillery",
    attack: "ranged",
    count: 3,
    power: 60,
    speed: 1,
    shot: { ...gunShot, radius: 1500, high: true },
  }),
  ...(["anti-large", "anti-infantry", "anti-air", "armour-piercing", "shielded", "swims", "regrows"] as const).map(
    (t) => plain(t, { traits: [t] }),
  ),
  plain("cheap", { traits: ["expendable"], hp: 1 }),
  plain("dear", { hp: 1 }),
  ...Object.keys(rules.skills).map((id) => plain(`can-${id}`, { skill: id })),
];
const context: FieldContext = { rules, troops: Object.fromEntries(list.map((t) => [t.id, t])) };

const meadow: FieldMap = {
  id: "meadow",
  name: "Луг",
  city: "Ніде",
  size: 32000,
  credit: "test",
  buildings: [],
  water: [],
  parks: [],
  squares: [],
  streets: [],
  bridges: [],
  trees: [],
  zones: {
    attacker: { x: 8000, y: 16000, w: 3000, h: 12000, facing: 4 },
    defender: { x: 24000, y: 16000, w: 3000, h: 12000, facing: 12 },
  },
};
const river: FieldMap = { ...meadow, id: "river", water: [[15000, 0, 17000, 0, 17000, 32000, 15000, 32000]] };

type Line = Array<Pick<SquadSetup, "troop" | "at" | "hero">>;
function battleOf(attacker: Line, defender: Line, map = meadow): { battle: FieldBattle; grid: FieldGrid } {
  const grid = prepareField(map);
  const battle = createFieldBattle(
    {
      id: "test",
      seed: 7,
      format: "quick",
      attacker: { doctrine: "aggressive", squads: attacker },
      defender: { doctrine: "defensive", squads: defender },
    },
    grid,
    context,
  );
  battle.phase = "fight";
  return { battle, grid };
}
const of = (battle: FieldBattle, i: number): Squad => battle.squads[i] as Squad;
const lost = (s: Squad) => s.maxHp - s.hp;
const step = (battle: FieldBattle, grid: FieldGrid, n = 1): FieldEvent[] =>
  Array.from({ length: n }, () => stepField(battle, grid, context)).flat();

/** What one tick of a hand-to-hand fight takes from the second squad. */
function blowOf(one: string, two: string): number {
  const { battle, grid } = battleOf(
    [{ troop: one, at: { x: 15600, y: 16000 } }],
    [{ troop: two, at: { x: 16200, y: 16000 } }],
  );
  step(battle, grid);
  expect(of(battle, 0).fighting).toBe(of(battle, 1).id);
  return lost(of(battle, 1));
}
/** What two ticks of shooting take from the second squad, which looks at the bow or away from it. */
function shotOf(two: string, away = false): number {
  const { battle, grid } = battleOf(
    [{ troop: "bow", at: { x: 13000, y: 16000 } }],
    [{ troop: two, at: { x: 17000, y: 16000 } }],
  );
  const foe = of(battle, 1);
  foe.stance = "defend";
  foe.order = { kind: "hold" };
  if (away) foe.dir = 4;
  step(battle, grid);
  return lost(foe);
}

describe("what a squad is made for", () => {
  it.each<[TroopTraitId, string, number]>([
    ["anti-large", "horse", rules.damage.antiLarge],
    ["anti-infantry", "foot", rules.damage.antiInfantry],
    ["anti-air", "bird", rules.damage.antiAir],
  ])("%s hits those it is made for harder, and nobody else", (trait, prey, percent) => {
    expect((100 * blowOf(trait, prey)) / blowOf("foot", prey)).toBeCloseTo(percent, -1);
    for (const other of ["horse", "foot", "bird"].filter((t) => t !== prey))
      expect(blowOf(trait, other), other).toBe(blowOf("foot", other));
  });

  it("goes through armour, and gains nothing on those who have none", () => {
    expect(blowOf("armour-piercing", "iron")).toBeGreaterThan(blowOf("foot", "iron") * 1.2);
  });

  it("takes shots on the shields, but only from the front", () => {
    expect(shotOf("shielded")).toBeLessThan(shotOf("foot") * 0.75);
    expect(shotOf("shielded", true)).toBe(shotOf("foot", true));
  });

  it("closes its wounds by itself", () => {
    const { battle, grid } = battleOf([{ troop: "regrows" }, { troop: "foot" }], [{ troop: "foot" }]);
    for (const i of [0, 1]) of(battle, i).hp /= 2;
    step(battle, grid, 3);
    expect(of(battle, 0).hp).toBeGreaterThan(of(battle, 0).maxHp / 2);
    expect(of(battle, 1).hp).toBe(of(battle, 1).maxHp / 2);
  });

  it("is not mourned when it is cheap", () => {
    const heart = (troop: string) => {
      const { battle, grid } = battleOf(
        [
          { troop, at: { x: 15600, y: 16000 } },
          { troop: "foot", at: { x: 15000, y: 17600 } },
        ],
        [{ troop: "foot", at: { x: 16200, y: 16000 } }],
      );
      of(battle, 1).order = { kind: "hold" };
      const events = step(battle, grid, 2);
      expect(events.some((e) => (e.type === "dead" || e.type === "fled") && e.squad === of(battle, 0).id)).toBe(true);
      return of(battle, 1).morale;
    };
    expect(heart("cheap")).toBeGreaterThan(heart("dear"));
  });
});

describe("those who swim", () => {
  it("cross a river where there is no bridge, and nobody else does", () => {
    const { battle, grid } = battleOf(
      [
        { troop: "swims", at: { x: 13000, y: 14000 } },
        { troop: "foot", at: { x: 13000, y: 18000 } },
      ],
      [{ troop: "foot", at: { x: 26000, y: 16000 } }],
      river,
    );
    of(battle, 2).order = { kind: "hold" };
    of(battle, 2).stance = "defend";
    const [swimmer, walker] = [of(battle, 0), of(battle, 1)];
    let wet = 0;
    for (let i = 0; i < 24 && swimmer.x < 18000; i++) {
      step(battle, grid);
      if (swimmer.x > 15000 && swimmer.x < 17000) wet++;
    }
    expect(swimmer.x).toBeGreaterThan(17000);
    expect(wet).toBeGreaterThan(2);
    expect(walker.x).toBeLessThan(15000);
  });
});

describe("guns", () => {
  it("shoot far, once in a while, and at nobody who is too close", () => {
    const { battle, grid } = battleOf(
      [{ troop: "gun", at: { x: 8000, y: 16000 } }],
      [{ troop: "foot", at: { x: 17000, y: 16000 } }],
    );
    of(battle, 1).order = { kind: "hold" };
    of(battle, 1).stance = "defend";
    const shots = step(battle, grid, 8).filter((e) => e.type === "hit" && e.how === "gun");
    expect(shots).toHaveLength(2);
    const near = battleOf(
      [{ troop: "gun", at: { x: 15000, y: 16000 } }],
      [{ troop: "bird", at: { x: 16300, y: 16000 } }],
    );
    of(near.battle, 1).order = { kind: "hold" };
    of(near.battle, 1).stance = "defend";
    expect(step(near.battle, near.grid, 1).some((e) => e.type === "hit" && e.how === "gun")).toBe(false);
  });

  it("hit everybody around when they throw bombs", () => {
    const { battle, grid } = battleOf(
      [{ troop: "mortar", at: { x: 10000, y: 16000 } }],
      [
        { troop: "foot", at: { x: 17000, y: 15500 } },
        { troop: "foot", at: { x: 17000, y: 16500 } },
        { troop: "foot", at: { x: 17000, y: 21000 } },
      ],
    );
    for (const i of [1, 2, 3]) of(battle, i).order = { kind: "hold" };
    step(battle, grid);
    expect([1, 2, 3].map((i) => lost(of(battle, i)) > 0)).toEqual([true, true, false]);
  });

  it("break a tower that could answer, then make one hole in the wall and turn to the people behind it", () => {
    const { battle, grid } = battleOf(
      [{ troop: "gun", at: { x: 9000, y: 16000 } }],
      [{ troop: "foot", at: { x: 30000, y: 16000 } }],
    );
    of(battle, 1).order = { kind: "hold" };
    of(battle, 1).stance = "defend";
    const wall = (id: string, kind: "archer-tower" | "gate" | "fence", y: number) => ({
      id,
      side: "defender" as const,
      kind,
      a: { x: 16000, y },
      b: { x: 16000, y: kind === "archer-tower" ? y : y + 1000 },
      hp: 1000,
      maxHp: 1000,
      spent: false,
      target: null,
    });
    battle.structures.push(wall("t", "archer-tower", 14000), wall("g", "gate", 15500), wall("f", "fence", 16500));
    const events = step(battle, grid, 30);
    const shelled = events.flatMap((e) => (e.type === "shell" ? [e.structure] : []));
    expect([...new Set(shelled)]).toEqual(["t", "g"]);
    expect(events.filter((e) => e.type === "breach")).toHaveLength(2);
    expect(battle.structures.map((s) => s.hp > 0)).toEqual([false, false, true]);
  });
});

describe("what a squad can do when it is told to", () => {
  const fight = (one: string, two = "foot") => {
    const all = battleOf([{ troop: one, at: { x: 15600, y: 16000 } }], [{ troop: two, at: { x: 16200, y: 16000 } }]);
    step(all.battle, all.grid);
    return all;
  };
  const use = (battle: FieldBattle) =>
    giveOrder(battle, "attacker", { type: "skill", squads: [of(battle, 0).id] }, context);

  it("costs an order, works for a while and then needs a rest", () => {
    const { battle, grid } = fight("can-harder");
    const points = battle.sides.attacker.points;
    expect(use(battle)).toBe(null);
    expect(battle.sides.attacker.points).toBe(points - rules.command.costs.skill);
    expect(use(battle)).toBe("resting");
    const before = lost(of(battle, 1));
    const events = step(battle, grid);
    expect(events).toContainEqual({ type: "skill", squad: of(battle, 0).id, skill: "harder", foe: null });
    // Twice as hard as in the tick before it, a few of the fallen aside.
    expect(lost(of(battle, 1)) - before).toBeGreaterThan(before * 1.6);
    expect(effectPower(of(battle, 0), "harder")).toBe(100);
    step(battle, grid, 3);
    expect(effectPower(of(battle, 0), "harder")).toBe(0);
    expect(use(battle)).toBe("resting");
    expect(skillRests(battle, of(battle, 0))).toBeGreaterThan(0);
    step(battle, grid, 5);
    expect(skillRests(battle, of(battle, 0))).toBe(0);
  });

  it("strikes one more blow, at one enemy or at all around", () => {
    const taken = (troop: string) => {
      const { battle, grid } = fight(troop);
      use(battle);
      const [before, events] = [lost(of(battle, 1)), step(battle, grid)];
      return {
        hits: events.filter((e) => e.type === "hit" && e.how === "skill").length,
        by: lost(of(battle, 1)) - before,
      };
    };
    const usual = taken("foot");
    expect(usual.hits).toBe(0);
    expect(taken("can-blow")).toMatchObject({ hits: 1 });
    expect(taken("can-blow").by).toBeGreaterThan(usual.by * 3);
    expect(taken("can-circle").by).toBeGreaterThan(usual.by * 1.7);
  });

  it("frightens, mends, slows down and gives heart to friends", () => {
    const scared = fight("can-scare");
    const calm = fight("foot");
    use(scared.battle);
    step(scared.battle, scared.grid);
    step(calm.battle, calm.grid);
    expect(of(scared.battle, 1).morale).toBeLessThan(of(calm.battle, 1).morale - 2000);

    const hurt = fight("can-mend");
    of(hurt.battle, 0).hp = of(hurt.battle, 0).maxHp / 2;
    use(hurt.battle);
    step(hurt.battle, hurt.grid);
    expect(of(hurt.battle, 0).hp).toBeGreaterThan(of(hurt.battle, 0).maxHp / 2);

    const slow = fight("can-slow");
    use(slow.battle);
    step(slow.battle, slow.grid);
    expect(effectPower(of(slow.battle, 1), "weaker")).toBe(50);

    const { battle, grid } = battleOf(
      [
        { troop: "can-cheer", at: { x: 9000, y: 16000 } },
        { troop: "foot", at: { x: 9000, y: 18000 } },
        { troop: "foot", at: { x: 9000, y: 21500 } },
      ],
      [{ troop: "foot" }],
    );
    use(battle);
    step(battle, grid);
    expect([1, 2].map((i) => effectPower(of(battle, i), "harder"))).toEqual([30, 0]);
  });

  it("is refused with a reason", () => {
    const { battle } = battleOf([{ troop: "can-blow" }, { troop: "foot" }], [{ troop: "foot" }]);
    const why = (i: number) => orderProblem(battle, "attacker", { type: "skill", squads: [of(battle, i).id] }, context);
    expect(why(0)).toBe("nobody-near");
    expect(why(1)).toBe("no-skill");
    expect(why(2)).toBe("not-yours");
  });

  it("is used by the game's own commander", () => {
    const { battle, grid } = battleOf(
      [{ troop: "can-harder" }, { troop: "can-circle" }],
      [{ troop: "can-proof" }, { troop: "bow" }],
    );
    const used = new Set<string>();
    playField(battle, grid, context, 60, ["attacker", "defender"], (events) => {
      for (const e of events) if (e.type === "skill") used.add(e.skill);
      return undefined;
    });
    expect(used).toContain("harder");
    expect(used).toContain("circle");
  });
});
