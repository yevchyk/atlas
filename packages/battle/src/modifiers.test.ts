import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { applyAction, baseDamage, createBattle, effectiveStat, elementFactor } from "./battle";
import { type BattleRules, battleRulesSchema, defaultBattleRules } from "./rules";
import { autoPlay } from "./strategies";
import { unit } from "./test-fixtures";
import type { BattleInput, BattleState, UnitInput, UnitState } from "./types";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const rules = defaultBattleRules;

function battle(
  a: UnitInput[],
  b: UnitInput[],
  context: BattleInput["context"] = {},
  r: BattleRules = rules,
): BattleState {
  return createBattle({ sides: { a: { name: "A", units: a }, b: { name: "B", units: b } }, context }, 21, r);
}
const u = (state: BattleState, id: string) => state.units[id] as UnitState;

describe("content/battle/rules.json", () => {
  it("is valid and matches the engine defaults", () => {
    const parsed = battleRulesSchema.parse(
      JSON.parse(readFileSync(resolve(repoRoot, "content/battle/rules.json"), "utf8")),
    );
    expect(parsed).toMatchObject(defaultBattleRules);
  });

  it("refuses unknown terrains and weather", () => {
    expect(battleRulesSchema.safeParse({ ...rules, terrain: { lava: { fire: 0.5 } } }).success).toBe(false);
    expect(battleRulesSchema.safeParse({ ...rules, weather: { hail: {} } }).success).toBe(false);
  });
});

describe("faction synergy", () => {
  const squad = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      unit(`g${i}`, { faction: "grove-wardens", row: i < 3 ? "front" : "back", slot: i % 3 }),
    );

  it("2, 3 and 4 stacks of one faction give growing bonuses to those stacks only", () => {
    const two = battle([...squad(2), unit("loner", { slot: 2, faction: "iron-guild" })], [unit("e")]);
    expect(u(two, "g0").bonus).toEqual({ attack: 0.05, defense: 0 });
    expect(u(two, "loner").bonus).toEqual({ attack: 0, defense: 0 });
    expect(u(battle(squad(3), [unit("e")]), "g0").bonus).toEqual({ attack: 0.1, defense: 0.05 });
    expect(u(battle(squad(5), [unit("e")]), "g4").bonus).toEqual({ attack: 0.15, defense: 0.1 });
    expect(effectiveStat(u(battle(squad(4), [unit("e")]), "g0"), "attack", rules)).toBeCloseTo(5 * 1.15);
  });

  it("counts only its own side", () => {
    const state = battle([unit("a", { faction: "iron-guild" })], [unit("b", { faction: "iron-guild" })]);
    expect(u(state, "a").bonus.attack).toBe(0);
  });
});

describe("elements", () => {
  const stack = (id: string, element: UnitInput["element"]) =>
    unit(id, { element, stats: { hp: 40, attack: 6, defense: 2, speed: 5 } });

  it("are strong one way and weak the other, neutral otherwise", () => {
    const state = battle(
      [stack("water", "water")],
      [stack("fire", "fire"), stack("air", "air")].map((x, i) => ({ ...x, slot: i })),
    );
    expect(elementFactor(u(state, "water"), u(state, "fire"), rules)).toBe(1.25);
    expect(elementFactor(u(state, "fire"), u(state, "water"), rules)).toBe(0.8);
    expect(elementFactor(u(state, "water"), u(state, "air"), rules)).toBe(1);
    expect(baseDamage(u(state, "water"), u(state, "fire"), 1, rules)).toBeCloseTo(
      baseDamage(u(state, "water"), u(state, "air"), 1, rules) * 1.25,
    );
  });

  it("every element beats exactly one and is beaten by exactly one", () => {
    const elements = ["fire", "water", "earth", "air", "electro", "ice"] as const;
    for (const element of elements) {
      expect(rules.elements.beats[element]).toHaveLength(1);
      expect(elements.filter((other) => rules.elements.beats[other]?.includes(element))).toHaveLength(1);
    }
  });
});

describe("terrain and weather", () => {
  it("terrain boosts the elements at home there", () => {
    const state = battle(
      [unit("rock", { element: "earth" }), unit("spark", { element: "electro", slot: 1 })],
      [unit("e", { element: "air" })],
      {
        terrain: "forest",
      },
    );
    expect(u(state, "rock").bonus.attack).toBeCloseTo(0.1);
    expect(u(state, "spark").bonus.attack).toBe(0);
    expect(state.log).toContainEqual({ type: "bonus", unit: "rock", source: "terrain", attack: 0.1, defense: 0 });
  });

  it("weather boosts and weakens elements, and stacks with terrain", () => {
    const state = battle([unit("flame", { element: "fire" })], [unit("wave", { element: "water" })], {
      terrain: "water",
      weather: "rain",
    });
    expect(u(state, "flame").bonus.attack).toBeCloseTo(-0.1 - 0.15);
    expect(u(state, "wave").bonus.attack).toBeCloseTo(0.15 + 0.15);
  });

  it("change the damage dealt", () => {
    const hit = (weather?: string) =>
      100 * 5 -
      (
        applyAction(
          battle(
            [unit("flame", { element: "fire", stats: { hp: 40, attack: 6, defense: 2, speed: 9 } })],
            [unit("x", { element: "earth", count: 10, stats: { hp: 50, attack: 1, defense: 2, speed: 1 } })],
            { weather },
          ),
          {
            type: "attack",
            unit: "flame",
            target: "x",
          },
        ).units.x as UnitState
      ).hpLeft;
    expect(hit("heat")).toBeGreaterThan(hit());
    expect(hit("rain")).toBeLessThan(hit());
  });
});

describe("without modifiers", () => {
  it("a battle is exactly what it was before modifiers existed", () => {
    const neutral: BattleRules = {
      ...rules,
      synergies: { thresholds: [] },
      elements: { strong: 1, weak: 1, beats: {} },
      terrain: {},
      weather: {},
    };
    const lineUp = (): [UnitInput[], UnitInput[]] => [
      [unit("a1", { element: "earth" }), unit("a2", { element: "earth", slot: 1, attackKind: "ranged" })],
      [unit("b1", { element: "earth" }), unit("b2", { element: "earth", row: "back", attackKind: "magic-area" })],
    ];
    const withRules = autoPlay(battle(...lineUp(), {}, rules), { a: "aggressive", b: "defensive" });
    const withoutRules = autoPlay(battle(...lineUp(), {}, neutral), { a: "aggressive", b: "defensive" });
    expect(withRules.log).toEqual(withoutRules.log);
    expect(withRules.result).toEqual(withoutRules.result);
    expect(withRules.log.some((e) => e.type === "bonus")).toBe(false);
  });
});
