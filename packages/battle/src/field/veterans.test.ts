import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  bandInBattle,
  type FieldMap,
  fieldRulesSchema,
  type SquadBand,
  type Troop,
  troopListSchema,
  veteranRulesSchema,
} from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { createFieldBattle, type FieldContext, playField, prepareField, type SquadSetup, taleOf } from "../field";

const content = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../content/battle");
const read = (path: string): unknown => JSON.parse(readFileSync(join(content, path), "utf8"));
const context: FieldContext = {
  rules: fieldRulesSchema.parse(read("field.json")),
  troops: Object.fromEntries(troopListSchema.parse(read("troops.json")).map((t) => [t.id, t])),
};
const veterans = veteranRulesSchema.parse(read("veterans.json"));
const both = ["attacker", "defender"] as const;

/** Two banks and one bridge between them. */
const river: FieldMap = {
  id: "river",
  name: "Річка",
  city: "Ніде",
  size: 32000,
  credit: "test",
  buildings: [],
  water: [[15000, 0, 17000, 0, 17000, 32000, 15000, 32000]],
  parks: [],
  squares: [],
  streets: [],
  bridges: [{ line: [14000, 16000, 18000, 16000], width: 1000 }],
  trees: [],
  zones: {
    attacker: { x: 12000, y: 16000, w: 2500, h: 9000, facing: 4 },
    defender: { x: 20000, y: 16000, w: 2500, h: 9000, facing: 12 },
  },
};
const meadow: FieldMap = { ...river, id: "meadow", water: [], bridges: [] };

const play = (attacker: SquadSetup[], defender: SquadSetup[], map = meadow, seed = 7) => {
  const grid = prepareField(map);
  const battle = createFieldBattle(
    {
      id: "test",
      seed,
      format: "quick",
      attacker: { doctrine: "aggressive", squads: attacker },
      defender: { doctrine: "aggressive", squads: defender },
    },
    grid,
    context,
  );
  playField(battle, grid, context, 400, both);
  return battle;
};
const legend: SquadBand = bandInBattle(veterans, "b1", {
  troop: "kozak",
  name: "Гірка сіль",
  count: 40,
  battles: 12,
  wins: 9,
  kills: 300,
  scars: 2,
  traits: ["bridge", "steady"],
});

describe("a squad with a name", () => {
  it("fights under it and is the better one of two equal squads", () => {
    let won = 0;
    for (let seed = 1; seed <= 9; seed++) {
      const battle = play([{ troop: "kozak", band: legend }], [{ troop: "kozak" }], meadow, seed);
      expect(battle.squads[0]?.name).toBe("Гірка сіль");
      if (battle.winner === "attacker") won += 1;
    }
    expect(won).toBeGreaterThanOrEqual(8);
  });

  it("is still no match for twice as many", () => {
    const battle = play([{ troop: "kozak", band: legend }], [{ troop: "kozak" }, { troop: "kozak" }]);
    expect(battle.winner).toBe("defender");
  });
});

describe("deeds", () => {
  const tale = (battle: ReturnType<typeof play>, i: number) => {
    const s = battle.squads[i] as (typeof battle.squads)[number];
    return taleOf(s, context.troops[s.troop] as Troop, { won: battle.winner === s.side, returnShare: 50 });
  };

  it("on a bridge are counted there only", () => {
    const army = [{ troop: "druzhynnyk" }, { troop: "druzhynnyk" }];
    const over = play(army, [{ troop: "kozak" }, { troop: "kozak" }], river);
    expect(over.squads.some((s) => (s.deeds?.bridge ?? 0) > 0)).toBe(true);
    const flat = play(army, [{ troop: "kozak" }, { troop: "kozak" }]);
    expect(flat.squads.every((s) => s.deeds?.bridge === 0)).toBe(true);
  });

  it("tell charges, shots and monsters apart", () => {
    const battle = play(
      [{ troop: "vershnyk" }, { troop: "strilets" }, { troop: "druzhynnyk" }],
      [{ troop: "bear" }, { troop: "bear" }, { troop: "rats" }],
    );
    const [riders, shooters] = [tale(battle, 0), tale(battle, 1)];
    expect(riders.deeds.charges).toBeGreaterThan(0);
    expect(riders.deeds.shot).toBe(0);
    expect(shooters.deeds.shot).toBeGreaterThan(0);
    const monsters = [0, 1, 2].reduce((n, i) => n + tale(battle, i).deeds.monsters, 0);
    expect(monsters).toBeGreaterThan(0);
  });

  it("give back the living and half of the fallen; a squad that ran has not stood firm", () => {
    const battle = play([{ troop: "kozak" }], [{ troop: "kozak" }, { troop: "kozak" }]);
    const lost = tale(battle, 0);
    expect(lost.sent).toBe(40);
    expect(lost.back).toBe(lost.alive + Math.floor((40 - lost.alive) / 2));
    expect(lost.won).toBe(false);
    expect(lost.deeds.strain).toBe(0);
  });
});
