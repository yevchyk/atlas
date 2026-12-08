import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type Ability, abilitySchema, createRng } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { applyAction, createBattle, currentUnit } from "./battle";
import { defaultBattleRules } from "./rules";
import { autoPlay, chooseAction, legalActions, type StrategyId, strategyIds } from "./strategies";
import { unit } from "./test-fixtures";
import type { AttackKind, BattleState, UnitInput, UnitState } from "./types";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const library: Ability[] = JSON.parse(readFileSync(resolve(repoRoot, "content/abilities.json"), "utf8")).map(
  (a: unknown) => abilitySchema.parse(a),
);

function battle(a: UnitInput[], b: UnitInput[], seed = 3): BattleState {
  return createBattle(
    { sides: { a: { name: "A", units: a }, b: { name: "B", units: b } } },
    seed,
    defaultBattleRules,
    library,
  );
}

const hero = (overrides: Partial<UnitInput> = {}) =>
  unit("hero", { stats: { hp: 40, attack: 8, defense: 3, speed: 9 }, count: 5, attackKind: "ranged", ...overrides });

describe("strategies choose like their names say", () => {
  it("aggressive hits where it does the most damage", () => {
    const state = battle(
      [hero()],
      [
        unit("armoured", { slot: 0, stats: { hp: 60, attack: 2, defense: 20, speed: 1 } }),
        unit("soft", { slot: 1, stats: { hp: 60, attack: 2, defense: 0, speed: 1 } }),
      ],
    );
    expect(chooseAction(state, "aggressive")).toEqual({ type: "attack", unit: "hero", target: "soft" });
  });

  it("focus-strongest goes for the most dangerous stack, even if it is tough", () => {
    const state = battle(
      [hero()],
      [
        unit("brute", { slot: 0, count: 10, stats: { hp: 60, attack: 9, defense: 12, speed: 1 } }),
        unit("weakling", { slot: 1, count: 3, stats: { hp: 30, attack: 2, defense: 0, speed: 1 } }),
      ],
    );
    expect(chooseAction(state, "focus-strongest")).toMatchObject({ target: "brute" });
    expect(chooseAction(state, "aggressive")).toMatchObject({ target: "weakling" });
  });

  it("defensive heals a badly wounded ally; aggressive keeps hitting", () => {
    const state = battle(
      [
        hero({ abilities: ["regrowth"], count: 6, stats: { hp: 40, attack: 4, defense: 3, speed: 9 } }),
        unit("tank", { slot: 1, count: 6, stats: { hp: 60, attack: 3, defense: 5, speed: 2 } }),
      ],
      [unit("enemy", { count: 3, stats: { hp: 40, attack: 6, defense: 0, speed: 1 } })],
    );
    (state.units.tank as UnitState).hpLeft = 120;
    (state.units.hero as UnitState).energy = 3;
    expect(chooseAction(state, "defensive")).toEqual({ type: "ability", unit: "hero", ability: "regrowth" });
    expect(chooseAction(state, "aggressive")).toMatchObject({ type: "attack" });
  });

  it("protect-temporary removes the enemy that can reach temporary creatures", () => {
    const state = battle(
      [
        hero(),
        unit("hired", { row: "back", slot: 1, temporary: true, stats: { hp: 30, attack: 3, defense: 1, speed: 2 } }),
      ],
      [
        unit("brute", { slot: 0, count: 8, attackKind: "melee", stats: { hp: 60, attack: 8, defense: 2, speed: 1 } }),
        unit("sniper", {
          row: "back",
          slot: 0,
          count: 4,
          attackKind: "ranged",
          stats: { hp: 30, attack: 6, defense: 2, speed: 1 },
        }),
      ],
    );
    // The front row stands, so only the sniper can hit the temporary stack in the back.
    expect(chooseAction(state, "protect-temporary")).toMatchObject({ target: "sniper" });
    expect(chooseAction(state, "focus-strongest")).toMatchObject({ target: "brute" });
  });

  it("never peeks at the random roll: the choice is the same whatever the seed", () => {
    const pick = (seed: number) =>
      chooseAction(
        battle(
          [hero()],
          [
            unit("x", { slot: 0, stats: { hp: 50, attack: 2, defense: 4, speed: 1 } }),
            unit("y", { slot: 1, stats: { hp: 50, attack: 2, defense: 4, speed: 1 } }),
          ],
          seed,
        ),
        "aggressive",
      );
    const choices = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => JSON.stringify(pick(seed))));
    expect(choices.size).toBe(1);
  });
});

/** A random but valid line-up: up to 3+3 stacks, mixed kinds and abilities. */
function randomSquad(prefix: string, seed: number): UnitInput[] {
  const rng = createRng(seed);
  const kinds: AttackKind[] = ["melee", "ranged", "magic-area", "piercing", "assassin"];
  const squad: UnitInput[] = [];
  for (const row of ["front", "back"] as const) {
    for (let slot = 0; slot < 3; slot++) {
      if (squad.length > 0 && rng.chance(0.35)) continue;
      const ability = library[rng.int(0, library.length - 1)] as Ability;
      squad.push(
        unit(`${prefix}-${row}-${slot}`, {
          row,
          slot,
          count: rng.int(2, 8),
          attackKind: kinds[rng.int(0, kinds.length - 1)] as AttackKind,
          abilities: rng.chance(0.6) ? [ability.id] : [],
          temporary: rng.chance(0.3),
          stats: { hp: rng.int(20, 70), attack: rng.int(2, 9), defense: rng.int(0, 6), speed: rng.int(1, 6) },
        }),
      );
    }
  }
  return squad;
}

describe("auto-battle", () => {
  it("plays every pair of strategies to the end, deterministically, with only legal moves", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const a = strategyIds[seed % strategyIds.length] as StrategyId;
      const b = strategyIds[(seed * 3 + 1) % strategyIds.length] as StrategyId;
      const start = battle(randomSquad("a", seed * 2), randomSquad("b", seed * 2 + 1), seed);
      const finished = autoPlay(start, { a, b });
      expect(finished.result, `seed ${seed}: ${a} vs ${b}`).not.toBeNull();
      expect(autoPlay(start, { a, b })).toEqual(finished);
    }
  });

  it("only ever chooses actions from the legal list", () => {
    let state = battle(randomSquad("a", 101), randomSquad("b", 202), 9);
    for (let i = 0; i < 60 && !state.result; i++) {
      const unitNow = currentUnit(state) as UnitState;
      const choice = chooseAction(state, strategyIds[i % strategyIds.length] as StrategyId);
      expect(legalActions(state)).toContainEqual(choice);
      expect(choice.unit).toBe(unitNow.id);
      state = applyAction(state, choice);
    }
  });

  it("is better than doing nothing", () => {
    const start = battle(randomSquad("a", 7), randomSquad("b", 7), 7); // the same line-up on both sides
    let idle = start;
    while (!idle.result) {
      const unitNow = currentUnit(idle) as UnitState;
      idle = applyAction(
        idle,
        unitNow.side === "a" ? chooseAction(idle, "aggressive") : { type: "skip", unit: unitNow.id },
      );
    }
    expect(idle.result?.winner).toBe("a");
  });
});
