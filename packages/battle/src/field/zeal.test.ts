import { readFileSync } from "node:fs";
import { type FieldMap, fieldRulesSchema, troopListSchema } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import {
  afterOrders,
  createFieldBattle,
  type FieldBattle,
  type FieldContext,
  type FieldOrder,
  giveOrder,
  prepareField,
  type Squad,
  type SquadSetup,
  stepField,
  zealOf,
  zealReady,
} from "../field";

const read = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../content/battle/${path}`, import.meta.url), "utf8"));
const rules = fieldRulesSchema.parse(read("field.json"));
const context: FieldContext = {
  rules,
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
const hero = { id: "h", name: "Герой", model: "kozak" };

function battleOf(attacker: SquadSetup[], defender: SquadSetup[]): FieldBattle {
  const battle = createFieldBattle(
    {
      id: "test",
      seed: 5,
      format: "quick",
      attacker: { doctrine: "defensive", squads: attacker },
      defender: { doctrine: "defensive", squads: defender },
    },
    grid,
    context,
  );
  battle.phase = "fight";
  return battle;
}
const squad = (battle: FieldBattle, id: string): Squad => {
  const found = battle.squads.find((s) => s.id === id);
  if (!found) throw new Error(`nobody called ${id}`);
  return found;
};
const step = (battle: FieldBattle, ticks = 1) => {
  for (let i = 0; i < ticks; i++) stepField(battle, grid, context);
};

/** Two equal squads in a fight, with a hero of the first side far behind them or with nobody. */
const duel = (led = true) =>
  battleOf(
    [
      { troop: "kozak", at: { x: 15500, y: 16000, dir: 4 } },
      { troop: "kozak", at: { x: 6000, y: 16000, dir: 4 }, ...(led ? { hero } : {}) },
    ],
    [{ troop: "kozak", at: { x: 16200, y: 16000, dir: 12 } }],
  );
const strike: FieldOrder = { type: "attack", squads: ["a1"], target: "d1" };

describe("zeal", () => {
  it("is lit by an order to strike, spent by blows, and comes back after a rest", () => {
    const { blows, rest } = rules.command.zeal;
    const battle = duel();
    step(battle, 2);
    expect(squad(battle, "a1").fighting).toBe("d1");
    expect(zealReady(battle, squad(battle, "a1"))).toBe(true);
    expect(giveOrder(battle, "attacker", strike, context)).toBeNull();
    // Shown at once, though the order itself works from the next tick on.
    expect(zealOf(battle, squad(battle, "a1")).blows).toBe(0);
    const told = afterOrders(battle, rules);
    expect(zealOf(told, told.squads[0] as Squad).blows).toBe(blows);
    expect(battle.waiting).toHaveLength(1);

    let struck = 0;
    while (struck === 0 || zealOf(battle, squad(battle, "a1")).blows > 0) {
      step(battle);
      struck += 1;
      expect(struck).toBeLessThan(blows * 3);
    }
    const tired = zealOf(battle, squad(battle, "a1"));
    expect(tired.rests).toBeGreaterThan(0);
    expect(tired.rests).toBeLessThanOrEqual(rest);
    expect(zealReady(battle, squad(battle, "a1"))).toBe(false);
    // A word to those who are out of breath sends them, but lights nothing.
    giveOrder(battle, "attacker", strike, context);
    step(battle);
    expect(zealOf(battle, squad(battle, "a1")).blows).toBe(0);
    step(battle, rest);
    expect(zealReady(battle, squad(battle, "a1"))).toBe(true);
  });

  it("makes the blows harder", () => {
    const [plain, eager] = [duel(), duel()];
    for (const b of [plain, eager]) step(b, 2);
    giveOrder(eager, "attacker", strike, context);
    for (const b of [plain, eager]) step(b, rules.command.zeal.blows);
    expect(squad(eager, "d1").hp).toBeLessThan(squad(plain, "d1").hp);
  });

  it("needs a hero of that side on the field", () => {
    const battle = duel(false);
    step(battle, 2);
    expect(zealReady(battle, squad(battle, "a1"))).toBe(false);
    giveOrder(battle, "attacker", strike, context);
    step(battle);
    expect(zealOf(battle, squad(battle, "a1")).blows).toBe(0);
  });

  it("leaves the field as it is when nothing but spells is waiting", () => {
    const battle = duel();
    expect(afterOrders(battle, rules)).toBe(battle);
  });
});

describe("a squad sent to strike", () => {
  /** Riders and spearmen who look at each other over open ground: from which side the riders strike. */
  const ride = (sent: boolean) => {
    const battle = battleOf(
      [
        { troop: "vershnyk", at: { x: 12000, y: 16000, dir: 4 } },
        { troop: "kozak", at: { x: 6000, y: 16000, dir: 4 }, hero },
      ],
      [{ troop: "druzhynnyk", at: { x: 16300, y: 16000, dir: 12 } }],
    );
    squad(battle, "a1").stance = "attack";
    squad(battle, "a2").stance = "hold-fire";
    if (sent) giveOrder(battle, "attacker", strike, context);
    for (let i = 0; i < 30 && !squad(battle, "a1").fighting; i++) step(battle);
    const [rider, foe] = [squad(battle, "a1"), squad(battle, "d1")];
    return { met: rider.fighting, aside: Math.abs(rider.y - foe.y) };
  };

  it("looks for a flank; one that goes by itself takes the side it sees", () => {
    const [told, alone] = [ride(true), ride(false)];
    expect(told.met).toBe("d1");
    expect(alone.met).toBe("d1");
    expect(told.aside).toBeGreaterThan(alone.aside + 200);
  });
});
