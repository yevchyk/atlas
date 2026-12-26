import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type FieldMap, fieldRulesSchema, troopListSchema } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import {
  createFieldBattle,
  type FieldBattle,
  type FieldContext,
  giveOrder,
  prepareField,
  type SquadSetup,
  type StrategyId,
  stepField,
} from "../field";
import { commandSide } from "./commander";

const content = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../content/battle");
const read = (path: string): unknown => JSON.parse(readFileSync(join(content, path), "utf8"));
const context: FieldContext = {
  rules: fieldRulesSchema.parse(read("field.json")),
  troops: Object.fromEntries(troopListSchema.parse(read("troops.json")).map((t) => [t.id, t])),
};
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
const grid = prepareField(meadow);

function battleOf(attacker: SquadSetup[], defender: SquadSetup[], doctrine: StrategyId = "aggressive"): FieldBattle {
  const battle = createFieldBattle(
    {
      id: "test",
      seed: 7,
      format: "quick",
      attacker: { doctrine, squads: attacker },
      defender: { doctrine, squads: defender },
    },
    grid,
    context,
  );
  battle.phase = "fight";
  return battle;
}
const hero = { id: "h", name: "Герой", model: "kharakternyk" };

describe("the commander", () => {
  it("goes first when two careful armies only look at each other", () => {
    const battle = battleOf([{ troop: "druzhynnyk" }], [{ troop: "druzhynnyk" }, { troop: "druzhynnyk" }], "defensive");
    const met = () => battle.squads.some((s) => s.fighting);
    let ticks = 0;
    for (; ticks < 200 && !met(); ticks++) {
      const order = commandSide(battle, "defender", grid, context);
      if (order) giveOrder(battle, "defender", order, context);
      stepField(battle, grid, context);
    }
    expect(met()).toBe(true);
  });

  it("takes a worn hero out of the front row, and somebody meets the pursuer", () => {
    const battle = battleOf(
      [
        { troop: "kharakternyk", hero, at: { x: 15500, y: 16000 } },
        { troop: "kozak", at: { x: 12000, y: 18500 } },
      ],
      [{ troop: "druzhynnyk", at: { x: 16400, y: 16000 } }],
    );
    const lead = battle.squads.find((s) => s.hero);
    const foe = battle.squads.find((s) => s.side === "defender");
    if (!lead || !foe) throw new Error("no squads");
    for (let i = 0; i < 6 && !lead.fighting; i++) stepField(battle, grid, context);
    expect(lead.fighting).toBe(foe.id);
    // Without mana there is nothing to heal with.
    battle.sides.attacker.mana = 0;
    lead.hp = Math.trunc(lead.maxHp / 2);

    const away = commandSide(battle, "attacker", grid, context);
    expect(away).toMatchObject({ type: "disengage", squads: [lead.id] });
    if (away?.type !== "disengage" || !away.path[0]) throw new Error("no way");
    // Away from the enemy, not through them.
    expect(away.path[0].x).toBeLessThan(lead.x);
    giveOrder(battle, "attacker", away, context);
    stepField(battle, grid, context);

    const help = commandSide(battle, "attacker", grid, context);
    expect(help).toMatchObject({ type: "attack", target: foe.id });
    expect(help?.type === "attack" && help.squads.includes(lead.id)).toBe(false);
  });

  it("keeps the last squad in the fight, whoever leads it", () => {
    const battle = battleOf(
      [{ troop: "kharakternyk", hero, at: { x: 15500, y: 16000 } }],
      [{ troop: "druzhynnyk", at: { x: 16400, y: 16000 } }],
    );
    const [lead] = battle.squads;
    if (!lead) throw new Error("no squads");
    for (let i = 0; i < 6 && !lead.fighting; i++) stepField(battle, grid, context);
    lead.hp = Math.trunc(lead.maxHp / 2);
    battle.sides.attacker.mana = 0;
    expect(commandSide(battle, "attacker", grid, context)?.type).not.toBe("disengage");
  });

  it("sends a squad with free hands against an enemy a friend already holds", () => {
    const battle = battleOf(
      [
        { troop: "druzhynnyk", at: { x: 15500, y: 16000 } },
        { troop: "kozak", at: { x: 13000, y: 19500 } },
      ],
      [{ troop: "druzhynnyk", at: { x: 16400, y: 16000 } }],
    );
    const [holds, free] = battle.squads;
    const foe = battle.squads.find((s) => s.side === "defender");
    if (!holds || !free || !foe) throw new Error("no squads");
    for (let i = 0; i < 6 && !holds.fighting; i++) stepField(battle, grid, context);
    expect(free.fighting).toBe(null);
    // Both have used what they can do: nothing else to say to them.
    holds.skillAt = 99;
    free.skillAt = 99;
    expect(commandSide(battle, "attacker", grid, context)).toMatchObject({
      type: "attack",
      squads: [free.id],
      target: foe.id,
    });
  });
});
