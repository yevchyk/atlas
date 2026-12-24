import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type FieldMap, fieldRulesSchema, type Gift, troopListSchema } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import {
  createFieldBattle,
  type FieldContext,
  type FieldSide,
  giveOrder,
  orderProblem,
  playField,
  prepareField,
  type SquadHero,
  type SquadSetup,
  spellCost,
} from "../field";

const content = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../content/battle");
const read = (path: string): unknown => JSON.parse(readFileSync(join(content, path), "utf8"));
const base = fieldRulesSchema.parse(read("field.json"));
const gift = (kind: Gift["kind"], more: Partial<Gift> = {}): Gift => ({
  name: kind,
  about: "{n}",
  kind,
  power: 40,
  perLevel: 5,
  reach: 3000,
  ...more,
});
const context: FieldContext = {
  rules: {
    ...base,
    gifts: {
      harder: gift("harder"),
      bows: gift("harder", { classes: ["ranged"] }),
      tougher: gift("tougher"),
      faster: gift("faster"),
      steady: gift("steady"),
      mending: gift("mending", { power: 20 }),
      thrift: gift("thrift", { spell: "fire-rain", reach: 0 }),
    },
  },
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
const leader = (more: Partial<SquadHero> = {}): SquadHero => ({ id: "h", name: "Герой", model: "kozak", ...more });

function battleOf(attacker: SquadSetup[], defender: SquadSetup[] = [{ troop: "kozak" }]) {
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
const both: readonly FieldSide[] = [];

/** Two squads locked in a fight with the hero's squad near or far; what is left of both after a while. */
function duel(hero: Partial<SquadHero>, heroAt = { x: 14000, y: 15000 }, troop = "kozak") {
  const battle = battleOf(
    [
      { troop, at: { x: 15500, y: 16000, dir: 4 } },
      { troop: "mavka", hero: leader(hero), at: heroAt },
    ],
    [{ troop: "kozak", at: { x: 16200, y: 16000, dir: 12 } }],
  );
  const healer = battle.squads.find((s) => s.id === "a2");
  if (healer) healer.stance = "hold-fire";
  playField(battle, grid, context, 6, both);
  const hp = (id: string) => battle.squads.find((s) => s.id === id)?.hp ?? 0;
  return { own: hp("a1"), foe: hp("d1") };
}

describe("gifts of heroes", () => {
  it("change nothing for a hero without one", () => {
    expect(duel({})).toEqual(duel({ level: 9, gift: "nobody-knows" }));
  });

  it("make squads near the hero strike harder or take less, and grow with the level", () => {
    const plain = duel({});
    expect(duel({ gift: "harder" }).foe).toBeLessThan(plain.foe);
    expect(duel({ gift: "harder", level: 5 }).foe).toBeLessThan(duel({ gift: "harder" }).foe);
    expect(duel({ gift: "tougher" }).own).toBeGreaterThan(plain.own);
  });

  it("work only near the hero and only for their own kind of troops", () => {
    const far = { x: 8000, y: 8000 };
    expect(duel({ gift: "harder" }, far)).toEqual(duel({}, far));
    expect(duel({ gift: "bows" })).toEqual(duel({}));
  });

  it("hurry a march", () => {
    const run = (hero: Partial<SquadHero>) => {
      const battle = battleOf([{ troop: "kozak", hero: leader(hero), at: { x: 8000, y: 16000 } }]);
      giveOrder(battle, "attacker", { type: "move", squads: ["a1"], path: [{ x: 8000, y: 28000 }] }, context);
      playField(battle, grid, context, 5, both);
      return battle.squads[0]?.y ?? 0;
    };
    expect(run({ gift: "faster" })).toBeGreaterThan(run({}));
  });

  it("mend those who rest", () => {
    const rest = (hero: Partial<SquadHero>) => {
      const battle = battleOf([{ troop: "kozak", hero: leader(hero) }]);
      const squad = battle.squads[0];
      if (squad) squad.hp = Math.trunc(squad.maxHp / 2);
      playField(battle, grid, context, 5, both);
      return squad?.hp ?? 0;
    };
    expect(rest({ gift: "mending" })).toBeGreaterThan(rest({}));
  });

  it("make one spell cheaper", () => {
    const price = base.spells["fire-rain"]?.mana ?? 0;
    const battle = battleOf([{ troop: "kozak", hero: leader({ gift: "thrift", level: 3 }) }]);
    expect(spellCost(battle, "attacker", "fire-rain", context.rules)).toBe(price - Math.trunc(price / 2));
    expect(spellCost(battle, "attacker", "fog", context.rules)).toBe(base.spells.fog?.mana);
    const before = battle.sides.attacker.mana;
    const at = { x: 9000, y: 16000 };
    expect(giveOrder(battle, "attacker", { type: "cast", spell: "fire-rain", at }, context)).toBeNull();
    expect(before - battle.sides.attacker.mana).toBe(price - Math.trunc(price / 2));
  });
});

describe("spells of heroes", () => {
  it("are all known to a hero without a list, and only the listed ones to others", () => {
    const at = { x: 9000, y: 16000 };
    const cast = (hero: Partial<SquadHero>) =>
      orderProblem(
        battleOf([{ troop: "kozak", hero: leader(hero) }]),
        "attacker",
        { type: "cast", spell: "fog", at },
        context,
      );
    expect(cast({})).toBeNull();
    expect(cast({ spells: ["fog"] })).toBeNull();
    expect(cast({ spells: ["fire-rain"] })).toBe("unknown-spell");
  });
});
