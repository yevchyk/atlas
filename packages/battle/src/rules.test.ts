import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { elementIds, statusKindIds, terrainIds } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { type BattleRules, battleRulesSchema, defaultBattleRules, weatherIds } from "./rules";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

/** A fresh, editable copy of the default rules. */
const rules = (): BattleRules => structuredClone(defaultBattleRules);
const accepts = (value: unknown) => battleRulesSchema.safeParse(value).success;

/** Drops every `note` key, at any depth. */
function withoutNotes(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutNotes);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== "note")
        .map(([key, v]) => [key, withoutNotes(v)]),
    );
  }
  return value;
}

describe("defaultBattleRules", () => {
  it("passes its own schema unchanged", () => {
    expect(battleRulesSchema.parse(rules())).toEqual(defaultBattleRules);
  });

  it("is exactly content/battle/rules.json, apart from notes", () => {
    const json = JSON.parse(readFileSync(resolve(repoRoot, "content/battle/rules.json"), "utf8"));
    expect(withoutNotes(battleRulesSchema.parse(json))).toEqual(defaultBattleRules);
  });

  it("has a rule for every status kind and covers every weather", () => {
    expect(Object.keys(defaultBattleRules.statuses).sort()).toEqual([...statusKindIds].sort());
    expect(Object.keys(defaultBattleRules.weather).sort()).toEqual([...weatherIds].sort());
    for (const terrain of Object.keys(defaultBattleRules.terrain)) {
      expect(terrainIds).toContain(terrain);
    }
  });

  it("gives every element something it beats", () => {
    expect(Object.keys(defaultBattleRules.elements.beats).sort()).toEqual([...elementIds].sort());
  });
});

describe("battleRulesSchema: board and damage", () => {
  it("keeps 1 to 6 places in a row", () => {
    for (const [slotsPerRow, ok] of [
      [0, false],
      [1, true],
      [6, true],
      [7, false],
      [2.5, false],
    ] as const) {
      expect(accepts({ ...rules(), slotsPerRow }), `slotsPerRow ${slotsPerRow}`).toBe(ok);
    }
  });

  it("keeps 1 to 200 rounds", () => {
    expect(accepts({ ...rules(), maxRounds: 0 })).toBe(false);
    expect(accepts({ ...rules(), maxRounds: 200 })).toBe(true);
    expect(accepts({ ...rules(), maxRounds: 201 })).toBe(false);
  });

  it("limits the damage spread and multipliers", () => {
    const damage = (patch: Partial<BattleRules["damage"]>) =>
      accepts({ ...rules(), damage: { ...rules().damage, ...patch } });
    expect(damage({ spread: 0 })).toBe(true);
    expect(damage({ spread: 0.5 })).toBe(true);
    expect(damage({ spread: 0.51 })).toBe(false);
    expect(damage({ minimum: -1 })).toBe(false);
    expect(damage({ minimum: 0.5 })).toBe(false);
    expect(damage({ maxMultiplier: 1 })).toBe(true);
    expect(damage({ maxMultiplier: 0.99 })).toBe(false);
    expect(damage({ minMultiplier: 1 })).toBe(true);
    expect(damage({ minMultiplier: 1.01 })).toBe(false);
    expect(damage({ minMultiplier: 0 })).toBe(false);
    expect(damage({ bonusPerPointAbove: -0.01 })).toBe(false);
    expect(damage({ penaltyPerPointBelow: -0.01 })).toBe(false);
  });
});

describe("battleRulesSchema: attack kinds", () => {
  const withMelee = (melee: unknown) => accepts({ ...rules(), attackKinds: { ...rules().attackKinds, melee } });

  it("needs every attack kind", () => {
    const { assassin: _dropped, ...rest } = rules().attackKinds;
    expect(accepts({ ...rules(), attackKinds: rest })).toBe(false);
  });

  it("only knows front and any reach", () => {
    expect(withMelee({ reach: "any", factor: 1 })).toBe(true);
    expect(withMelee({ reach: "back", factor: 1 })).toBe(false);
  });

  it("needs positive factors, pierce shares and row multipliers", () => {
    expect(withMelee({ reach: "front", factor: 0 })).toBe(false);
    expect(withMelee({ reach: "front", factor: 1, pierce: 0 })).toBe(false);
    expect(withMelee({ reach: "front", factor: 1, vsBack: 0 })).toBe(false);
    expect(withMelee({ reach: "front", factor: 1, vsFront: -1 })).toBe(false);
    expect(withMelee({ reach: "front", factor: 1, pierce: 0.5, vsBack: 2, vsFront: 0.5 })).toBe(true);
  });

  it("only knows row area", () => {
    expect(withMelee({ reach: "front", factor: 1, area: "row" })).toBe(true);
    expect(withMelee({ reach: "front", factor: 1, area: "column" })).toBe(false);
  });
});

describe("battleRulesSchema: statuses", () => {
  const withPoison = (poison: unknown) => accepts({ ...rules(), statuses: { ...rules().statuses, poison } });

  it("needs a rule for every status kind", () => {
    const { inspire: _dropped, ...rest } = rules().statuses;
    expect(accepts({ ...rules(), statuses: rest })).toBe(false);
  });

  it("refuses unknown behaviors", () => {
    expect(withPoison({ behavior: "heal", maxTurns: 3 })).toBe(false);
    expect(withPoison({ maxTurns: 3 })).toBe(false);
  });

  it("needs a whole number of at least one turn", () => {
    expect(withPoison({ behavior: "dot", maxTurns: 1 })).toBe(true);
    expect(withPoison({ behavior: "dot", maxTurns: 0 })).toBe(false);
    expect(withPoison({ behavior: "dot", maxTurns: 1.5 })).toBe(false);
    expect(withPoison({ behavior: "dot" })).toBe(false);
  });

  it("lets any status use any behavior", () => {
    for (const behavior of ["dot", "stun", "shield", "turret"]) {
      expect(withPoison({ behavior, maxTurns: 2 }), behavior).toBe(true);
    }
  });

  it("keeps modifier shares between -0.9 and 5", () => {
    const modifier = (patch: object) => withPoison({ behavior: "modifier", maxTurns: 2, ...patch });
    expect(modifier({})).toBe(true);
    expect(modifier({ attack: -0.9, defense: 5 })).toBe(true);
    expect(modifier({ attack: -0.91 })).toBe(false);
    expect(modifier({ defense: 5.01 })).toBe(false);
  });
});

describe("battleRulesSchema: synergy thresholds", () => {
  const withThresholds = (thresholds: unknown) => accepts({ ...rules(), synergies: { thresholds } });
  const step = (stacks: number) => ({ stacks, attack: 0.1, defense: 0 });

  it("must go up in stacks", () => {
    expect(withThresholds([])).toBe(true);
    expect(withThresholds([step(2), step(5)])).toBe(true);
    expect(withThresholds([step(2), step(2)])).toBe(false);
    expect(withThresholds([step(3), step(2)])).toBe(false);
    expect(withThresholds([step(2), step(4), step(3)])).toBe(false);
  });

  it("starts at two stacks and never takes stats away", () => {
    expect(withThresholds([step(1)])).toBe(false);
    expect(withThresholds([{ stacks: 2, attack: -0.1, defense: 0 }])).toBe(false);
    expect(withThresholds([{ stacks: 2, attack: 0, defense: -0.1 }])).toBe(false);
  });
});

describe("battleRulesSchema: elements, terrain and weather", () => {
  const withElements = (patch: Partial<BattleRules["elements"]>) =>
    accepts({ ...rules(), elements: { ...rules().elements, ...patch } });

  it("keeps strong at least 1 and weak above 0 and at most 1", () => {
    expect(withElements({ strong: 1, weak: 1 })).toBe(true);
    expect(withElements({ strong: 0.99 })).toBe(false);
    expect(withElements({ weak: 1.01 })).toBe(false);
    expect(withElements({ weak: 0 })).toBe(false);
  });

  it("refuses unknown elements on either side of beats", () => {
    expect(withElements({ beats: { fire: ["ice", "water"] } })).toBe(true);
    expect(withElements({ beats: { lava: ["ice"] } as never })).toBe(false);
    expect(withElements({ beats: { fire: ["lava"] } as never })).toBe(false);
  });

  it("accepts any known terrain, including ones the defaults leave out", () => {
    expect(accepts({ ...rules(), terrain: { residential: { fire: 0.1 } } })).toBe(true);
    expect(accepts({ ...rules(), terrain: { note: "text is fine", forest: {} } })).toBe(true);
  });

  it("keeps element shares between -0.9 and 2 and refuses unknown elements", () => {
    const forest = (shares: object) => accepts({ ...rules(), terrain: { forest: shares } });
    expect(forest({ earth: -0.9, fire: 2 })).toBe(true);
    expect(forest({ earth: -0.91 })).toBe(false);
    expect(forest({ earth: 2.01 })).toBe(false);
    expect(forest({ lava: 0.1 })).toBe(false);
    expect(accepts({ ...rules(), weather: { rain: { lava: 0.1 } } })).toBe(false);
    expect(accepts({ ...rules(), weather: { storm: { electro: 3 } } })).toBe(false);
  });
});
