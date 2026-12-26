import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type FieldMap,
  type FieldScenario,
  fieldMapSchema,
  fieldRulesSchema,
  fieldScenarioSchema,
  troopListSchema,
} from "@atlas/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cellAt,
  createFieldBattle,
  type FieldBattle,
  type FieldContext,
  type FieldEvent,
  type FieldGrid,
  type FieldSide,
  forecast,
  formatOf,
  giveOrder,
  orderProblem,
  type Point,
  playField,
  prepareField,
  type SquadSetup,
  sideOfBlow,
  solid,
  startScenario,
  stepField,
  strengthLeft,
  ticksDue,
  viewField,
} from "../field";

const content = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../content/battle");
const read = (path: string): unknown => JSON.parse(readFileSync(join(content, path), "utf8"));
const context: FieldContext = {
  rules: fieldRulesSchema.parse(read("field.json")),
  troops: Object.fromEntries(troopListSchema.parse(read("troops.json")).map((t) => [t.id, t])),
};
const both: readonly FieldSide[] = ["attacker", "defender"];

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

type Line = Array<Pick<SquadSetup, "troop" | "at" | "hero" | "count">>;
function battleOf(attacker: Line, defender: Line, map = meadow, seed = 7): { battle: FieldBattle; grid: FieldGrid } {
  const grid = prepareField(map);
  const battle = createFieldBattle(
    {
      id: "test",
      seed,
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
const squad = (battle: FieldBattle, id: string) => {
  const found = battle.squads.find((s) => s.id === id);
  if (!found) throw new Error(id);
  return found;
};
const hero = { id: "h", name: "Герой", model: "kharakternyk" };

const scenarios = readdirSync(join(content, "scenarios")).map((f) => fieldScenarioSchema.parse(read(`scenarios/${f}`)));
const mapOf = (s: FieldScenario) => fieldMapSchema.parse(read(`fields/${s.map}.json`));

afterEach(() => vi.restoreAllMocks());

describe("field battle", () => {
  it("is the same battle for the same seed and never asks for chance or time outside", () => {
    vi.spyOn(Math, "random").mockImplementation(() => {
      throw new Error("Math.random in the engine");
    });
    vi.spyOn(Date, "now").mockImplementation(() => {
      throw new Error("Date.now in the engine");
    });
    const play = (seed: number) => {
      const army: Line = [{ troop: "kozak" }, { troop: "strilets" }, { troop: "vershnyk", hero }];
      const { battle, grid } = battleOf(army, [{ troop: "druzhynnyk" }, { troop: "luchnytsia" }], meadow, seed);
      playField(battle, grid, context, 60, both);
      return JSON.stringify(battle);
    };
    expect(play(11)).toBe(play(11));
    expect(play(11)).not.toBe(play(12));
  });

  it("does not favour a side when the armies are the same", () => {
    const wins = { attacker: 0, defender: 0, draw: 0 };
    const army: Line = [{ troop: "kozak" }, { troop: "strilets" }, { troop: "vershnyk" }, { troop: "kozak" }];
    // The same few steps decide such a battle again and again, so an end of the field may win more often than the
    // other one. Whoever attacks must not: every battle is played from both ends.
    const { attacker, defender } = meadow.zones;
    const ends = [meadow, { ...meadow, zones: { attacker: defender, defender: attacker } }];
    for (let seed = 1; seed <= 12; seed++) {
      for (const map of ends) {
        const { battle, grid } = battleOf(army, army, map, seed * 101);
        battle.sides.defender.doctrine = "aggressive";
        for (const s of battle.squads) s.stance = "attack";
        playField(battle, grid, context, 240, both);
        if (battle.winner) wins[battle.winner]++;
      }
    }
    expect(wins.attacker + wins.draw / 2).toBeGreaterThan(7);
    expect(wins.defender + wins.draw / 2).toBeGreaterThan(7);
  });

  it("holds a careful army in its place until the wait is over, then leads it on", () => {
    const { battle, grid } = battleOf([{ troop: "kozak" }], [{ troop: "druzhynnyk" }]);
    for (const s of battle.squads) s.stance = "defend";
    const { x, y } = squad(battle, "a1");
    const { wait } = context.rules.move;
    playField(battle, grid, context, wait, []);
    expect(squad(battle, "a1")).toMatchObject({ x, y });
    playField(battle, grid, context, 5, []);
    expect(squad(battle, "a1").x).toBeGreaterThan(x);
  });

  it("tells the front from the flank and the rear", () => {
    const { battle } = battleOf([{ troop: "kozak" }], [{ troop: "kozak", at: { x: 16000, y: 16000, dir: 4 } }]);
    const target = squad(battle, "d1");
    expect(sideOfBlow(target, { x: 17000, y: 16000 })).toBe("front");
    expect(sideOfBlow(target, { x: 16000, y: 17000 })).toBe("flank");
    expect(sideOfBlow(target, { x: 15000, y: 16000 })).toBe("rear");
  });

  it("hurts more when riders come from behind than when they run into set spears", () => {
    const left = (dir: number) => {
      const { battle, grid } = battleOf(
        [{ troop: "vytiaz", at: { x: 12000, y: 16000, dir: 4 } }],
        [{ troop: "druzhynnyk", at: { x: 16000, y: 16000, dir } }],
      );
      squad(battle, "d1").order = { kind: "hold" };
      playField(battle, grid, context, 14, []);
      return { riders: strengthLeft(battle, "attacker"), spears: strengthLeft(battle, "defender") };
    };
    const [behind, front] = [left(4), left(12)];
    expect(behind.riders).toBeGreaterThan(front.riders);
    expect(behind.spears).toBeLessThan(front.spears);
  });

  it("ends every ready scenario in time, with somebody standing", () => {
    for (const scenario of scenarios) {
      const { battle, grid } = startScenario(mapOf(scenario), scenario, context, "x", 5);
      const seen: FieldEvent[] = [];
      playField(battle, grid, context, 400, both, (events) => {
        seen.push(...events);
        return undefined;
      });
      expect(battle.phase, scenario.id).toBe("over");
      expect(battle.tick, scenario.id).toBeLessThanOrEqual(formatOf(context.rules, scenario.format).maxTicks);
      expect(
        seen.filter((e) => e.type === "over"),
        scenario.id,
      ).toHaveLength(1);
      expect(
        seen.some((e) => e.type === "fled"),
        scenario.id,
      ).toBe(true);
    }
  });
});

describe("orders", () => {
  it("cost command points and take effect on the next tick", () => {
    const { battle, grid } = battleOf([{ troop: "kozak", hero }], [{ troop: "kozak" }]);
    const before = battle.sides.attacker.points;
    const to: Point = { x: 9000, y: 12000 };
    expect(giveOrder(battle, "attacker", { type: "move", squads: ["a1"], path: [to] }, context)).toBeNull();
    expect(battle.sides.attacker.points).toBe(before - context.rules.command.costs.move);
    expect(squad(battle, "a1").order.kind).toBe("none");
    stepField(battle, grid, context);
    expect(squad(battle, "a1").order.kind).toBe("move");
  });

  it("are refused without points, for others' squads and for too many at once", () => {
    const line: Line = Array.from({ length: 5 }, () => ({ troop: "kozak" }));
    const { battle } = battleOf(line, [{ troop: "kozak" }]);
    const hold = (squads: string[]) => giveOrder(battle, "attacker", { type: "hold", squads }, context);
    expect(hold(["d1"])).toBe("not-yours");
    expect(hold([])).toBe("no-squad");
    expect(hold(["a1", "a2", "a3", "a4", "a5"])).toBe("too-many");
    // A horn is heard by all of them, wherever they stand.
    const all = battle.squads.filter((s) => s.side === "attacker").map((s) => s.id);
    expect(orderProblem(battle, "attacker", { type: "stance", squads: all, stance: "attack" }, context)).toBeNull();
    battle.sides.attacker.points = 0;
    expect(hold(["a1"])).toBe("no-points");
  });

  it("come back with time, but never over the ceiling", () => {
    const { battle, grid } = battleOf([{ troop: "kozak" }], [{ troop: "kozak" }]);
    battle.sides.attacker.points = 0;
    playField(battle, grid, context, context.rules.command.ticksPerPoint, []);
    expect(battle.sides.attacker.points).toBe(1);
    battle.sides.attacker.points = battle.sides.attacker.cap;
    playField(battle, grid, context, 6, []);
    expect(battle.sides.attacker.points).toBe(battle.sides.attacker.cap);
  });

  it("with a condition wait for their moment", () => {
    const { battle, grid } = battleOf([{ troop: "kozak" }], [{ troop: "vershnyk" }]);
    battle.sides.defender.doctrine = "aggressive";
    squad(battle, "d1").stance = "attack";
    const condition = { when: "enemy-near", act: "attack" } as const;
    expect(giveOrder(battle, "attacker", { type: "hold", squads: ["a1"], condition }, context)).toBeNull();
    const seen: FieldEvent[] = [];
    playField(battle, grid, context, 40, [], (events) => {
      seen.push(...events);
      return seen.some((e) => e.type === "condition");
    });
    expect(seen).toContainEqual({ type: "condition", squad: "a1", when: "enemy-near" });
  });
});

describe("after an attack", () => {
  it("leaves a careful squad where it has won, not where it once stood", () => {
    const { battle, grid } = battleOf(
      [{ troop: "kozak" }, { troop: "kozak", at: { x: 8000, y: 11000 } }],
      [{ troop: "rats", count: 4, at: { x: 13000, y: 16000 } }, { troop: "druzhynnyk" }],
    );
    for (const s of battle.squads) s.stance = "defend";
    const [mine, prey] = [squad(battle, "a1"), squad(battle, "d1")];
    const from = mine.x;
    expect(giveOrder(battle, "attacker", { type: "attack", squads: [mine.id], target: prey.id }, context)).toBeNull();
    for (let i = 0; i < 60 && prey.status === "line"; i++) stepField(battle, grid, context);
    expect(prey.status).not.toBe("line");
    stepField(battle, grid, context);
    expect(mine.post.x).toBeGreaterThan(from + 1000);
  });
});

describe("whoever was sent somewhere", () => {
  const far = { troop: "druzhynnyk", at: { x: 24000, y: 9000 } };

  it("stays there instead of running on after an enemy", () => {
    const { battle, grid } = battleOf([{ troop: "vershnyk", at: { x: 8000, y: 16000 } }, { troop: "kozak" }], [far]);
    const rider = squad(battle, "a1");
    const to = { x: 8000, y: 21000 };
    expect(giveOrder(battle, "attacker", { type: "move", squads: [rider.id], path: [to] }, context)).toBeNull();
    for (let i = 0; i < 14; i++) stepField(battle, grid, context);
    expect(rider.stance).toBe("defend");
    expect(Math.hypot(rider.x - to.x, rider.y - to.y)).toBeLessThan(600);
    // The rest of the army goes where its doctrine tells it.
    expect(squad(battle, "a2").x).toBeGreaterThan(9000);
  });

  it("does not run back into the fight it was led out of", () => {
    const { battle, grid } = battleOf(
      [{ troop: "vershnyk", at: { x: 8000, y: 16000 } }],
      [{ troop: "druzhynnyk", at: { x: 8900, y: 16000 } }],
    );
    const [rider, foe] = [squad(battle, "a1"), squad(battle, "d1")];
    for (let i = 0; i < 4 && !rider.fighting; i++) stepField(battle, grid, context);
    expect(rider.fighting).toBe(foe.id);
    foe.stance = "hold-fire";
    const away = { x: 8000, y: 27000 };
    expect(giveOrder(battle, "attacker", { type: "disengage", squads: [rider.id], path: [away] }, context)).toBeNull();
    for (let i = 0; i < 20; i++) stepField(battle, grid, context);
    expect(rider.order).toEqual({ kind: "hold" });
    expect(rider.fighting).toBeNull();
    expect(rider.y).toBeGreaterThan(24000);
  });
});

describe("a careful squad under fire", () => {
  // An archer beyond the ring the squad watches, but near enough to shoot into it.
  const far = { x: 21600, y: 16000 };
  const under = (foes: Line) => {
    const { battle, grid } = battleOf([{ troop: "druzhynnyk", at: { x: 16000, y: 16000 } }], foes);
    battle.siege = true;
    for (const s of battle.squads) s.stance = "defend";
    return { battle, grid };
  };

  it("goes for the shooter instead of waiting to be shot", () => {
    const { battle, grid } = under([{ troop: "luchnytsia", at: far }]);
    playField(battle, grid, context, 12, []);
    expect(squad(battle, "a1").x).toBeGreaterThan(17500);
  });

  it("steps out of reach when the shooter is too well guarded", () => {
    const guards: Line = [
      { troop: "druzhynnyk", at: { x: 22600, y: 15000 } },
      { troop: "druzhynnyk", at: { x: 22600, y: 17000 } },
    ];
    const { battle, grid } = under([{ troop: "luchnytsia", at: far }, ...guards]);
    playField(battle, grid, context, 12, []);
    expect(squad(battle, "a1").x).toBeLessThan(15800);
    expect(squad(battle, "a1").status).toBe("line");
  });
});

describe("the ground", () => {
  const river: FieldMap = {
    ...meadow,
    water: [[15000, 0, 17000, 0, 17000, 32000, 15000, 32000]],
    bridges: [{ line: [14400, 6000, 17600, 6000], width: 800 }],
  };

  it("lets walkers over a river only by the bridge", () => {
    const { battle, grid } = battleOf([{ troop: "kozak", at: { x: 13000, y: 16000 } }], [{ troop: "kozak" }], river);
    squad(battle, "d1").order = { kind: "hold" };
    giveOrder(battle, "attacker", { type: "move", squads: ["a1"], path: [{ x: 19000, y: 16000 }] }, context);
    const walker = squad(battle, "a1");
    let crossedAt: number | null = null;
    for (let i = 0; i < 80 && walker.x < 18500; i++) {
      stepField(battle, grid, context);
      expect(solid(grid, cellAt(grid, walker))).toBe(false);
      if (crossedAt === null && walker.x > 16000) crossedAt = walker.y;
    }
    expect(walker.x).toBeGreaterThan(17000);
    expect(Math.abs((crossedAt ?? 0) - 6000)).toBeLessThan(700);
  });

  it("is taken on a broad front: friends go round a house on both sides, not in one file", () => {
    // A house a little off the straight line: the south side is the shorter one for everybody.
    const house = {
      outline: [15000, 14200, 17000, 14200, 17000, 17000, 15000, 17000],
      height: 120,
      kind: "house" as const,
    };
    const map: FieldMap = { ...meadow, buildings: [house] };
    const north = (price: number): number => {
      const lane = { ...context.rules.move.lane, price };
      const rules = { ...context.rules, move: { ...context.rules.move, lane } };
      const own = [0, 1, 2, 3].map((i) => ({ troop: "kozak", at: { x: 8000 - i * 1400, y: 16000 } }));
      const { battle, grid } = battleOf(own, [{ troop: "stone-giant", at: { x: 24000, y: 16000 } }], map);
      const over = new Set<string>();
      for (let i = 0; i < 40; i++) {
        stepField(battle, grid, { ...context, rules });
        for (const s of battle.squads)
          if (s.side === "attacker" && s.y < 14200 && s.x > 15000 && s.x < 17000) over.add(s.id);
      }
      return over.size;
    };
    expect(north(0)).toBe(0);
    expect(north(context.rules.move.lane.price)).toBeGreaterThan(0);
  });

  it("does not stop those who fly", () => {
    const { battle, grid } = battleOf([{ troop: "vidma", at: { x: 13000, y: 16000 } }], [{ troop: "kozak" }], river);
    giveOrder(battle, "attacker", { type: "move", squads: ["a1"], path: [{ x: 19000, y: 16000 }] }, context);
    playField(battle, grid, context, 12, []);
    expect(squad(battle, "a1").x).toBeGreaterThan(17500);
  });
});

describe("a siege", () => {
  const siege = scenarios.find((s) => s.structures.length > 0) as FieldScenario;

  it("keeps the attackers outside until a wall is down", () => {
    const { battle, grid } = startScenario(mapOf(siege), siege, context, "x", 3);
    const walls = battle.structures.filter((t) => t.kind === "fence" || t.kind === "gate");
    const middle = { x: siege.castle?.x ?? 0, y: siege.castle?.y ?? 0 };
    const reach = Math.min(
      ...walls.map((w) => Math.hypot((w.a.x + w.b.x) / 2 - middle.x, (w.a.y + w.b.y) / 2 - middle.y)),
    );
    let breached = false;
    playField(battle, grid, context, 240, both, (events) => {
      breached ||= events.some((e) => e.type === "breach");
      if (breached) return true;
      for (const s of battle.squads) {
        if (s.side !== "attacker" || s.status !== "line" || context.troops[s.troop]?.traits.includes("flies")) continue;
        expect(Math.hypot(s.x - middle.x, s.y - middle.y), `${s.id} at ${battle.tick}`).toBeGreaterThan(reach * 0.8);
      }
      return undefined;
    });
    expect(breached).toBe(true);
  });

  it("hides traps from those who walk into them", () => {
    const { battle } = startScenario(mapOf(siege), siege, context, "x", 3);
    const traps = (side: FieldSide) => viewField(battle, side).structures.filter((t) => t.kind === "trap").length;
    expect(traps("defender")).toBeGreaterThan(0);
    expect(traps("attacker")).toBe(0);
  });
});

describe("what a player sees", () => {
  it("has no dice, no plans and no purse of the enemy", () => {
    const { battle } = battleOf([{ troop: "kozak" }], [{ troop: "kozak" }]);
    giveOrder(battle, "defender", { type: "move", squads: ["d1"], path: [{ x: 20000, y: 16000 }] }, context);
    const view = viewField(battle, "attacker");
    expect("rng" in view).toBe(false);
    expect(view.waiting).toEqual([]);
    expect(view.sides.defender).toMatchObject({ points: 0, mana: 0, spent: 0 });
    expect(view.sides.attacker.points).toBe(battle.sides.attacker.points);
    view.squads.length = 0;
    expect(battle.squads).toHaveLength(2);
  });

  it("can be forecast without touching the battle", () => {
    const { battle, grid } = battleOf([{ troop: "kozak" }], [{ troop: "zmii" }]);
    const before = JSON.stringify(battle);
    const soon = forecast(battle, grid, context, "attacker", ["defender"]);
    expect(JSON.stringify(battle)).toBe(before);
    expect(soon?.ticks).toBeGreaterThan(0);
    playField(battle, grid, context, soon?.ticks ?? 0, ["defender"]);
    expect(battle.tick).toBe(soon?.ticks);
  });

  it("follows the clock", () => {
    const { battle } = battleOf([{ troop: "kozak" }], [{ troop: "kozak" }]);
    battle.tick = 3;
    expect(ticksDue(battle, 0, 60_000 * 5 + 1, 60)).toBe(2);
    expect(ticksDue(battle, 0, 60_000, 60)).toBe(0);
  });
});
