import { describe, expect, it } from "vitest";
import { applyAction, baseDamage, createBattle, currentUnit, InvalidActionError, validTargets } from "./battle";
import { defaultBattleRules } from "./rules";
import { unit } from "./test-fixtures";
import type { AttackKind, BattleInput, BattleState, UnitInput } from "./types";

/**
 * Side a: one fast attacker of the given kind. Side b: a full defensive line —
 * front slots 0 and 1, back slots 0 and 2 — so reach, area and piercing all show.
 */
function setup(kind: AttackKind, attacker: Partial<UnitInput> = {}): BattleState {
  const input: BattleInput = {
    sides: {
      a: {
        name: "A",
        units: [
          unit("hero", { attackKind: kind, stats: { hp: 40, attack: 6, defense: 2, speed: 9 }, count: 4, ...attacker }),
        ],
      },
      b: {
        name: "B",
        units: [
          unit("front-0", { row: "front", slot: 0, stats: { hp: 30, attack: 2, defense: 2, speed: 1 }, count: 5 }),
          unit("front-1", { row: "front", slot: 1, stats: { hp: 30, attack: 2, defense: 2, speed: 1 }, count: 5 }),
          unit("back-0", { row: "back", slot: 0, stats: { hp: 30, attack: 2, defense: 2, speed: 1 }, count: 5 }),
          unit("back-2", { row: "back", slot: 2, stats: { hp: 30, attack: 2, defense: 2, speed: 1 }, count: 5 }),
        ],
      },
    },
  };
  const state = createBattle(input, 1234);
  expect(currentUnit(state)?.id).toBe("hero");
  return state;
}

const damageTo = (state: BattleState) =>
  Object.fromEntries(
    state.log
      .filter((e) => e.type === "damage")
      .map((e) => [e.type === "damage" ? e.unit : "", e.type === "damage" ? e.amount : 0]),
  );

describe("reach", () => {
  it("melee and piercing only reach the front row while it stands", () => {
    expect(validTargets(setup("melee"), "hero")).toEqual(["front-0", "front-1"]);
    expect(validTargets(setup("piercing"), "hero")).toEqual(["front-0", "front-1"]);
  });

  it("ranged, magic and assassins reach anyone", () => {
    for (const kind of ["ranged", "magic-area", "assassin"] as const) {
      expect(validTargets(setup(kind), "hero")).toEqual(["back-0", "back-2", "front-0", "front-1"]);
    }
  });

  it("melee reaches the back row once the front row has fallen", () => {
    const state = setup("melee");
    for (const id of ["front-0", "front-1"]) (state.units[id] as { hpLeft: number }).hpLeft = 0;
    expect(validTargets(state, "hero")).toEqual(["back-0", "back-2"]);
  });

  it("refuses illegal actions and leaves the state alone", () => {
    const state = setup("melee");
    const copy = structuredClone(state);
    expect(() => applyAction(state, { type: "attack", unit: "hero", target: "back-0" })).toThrow(InvalidActionError);
    expect(() => applyAction(state, { type: "attack", unit: "front-0", target: "hero" })).toThrow("turn");
    expect(() => applyAction(state, { type: "attack", unit: "hero", target: "nobody" })).toThrow(InvalidActionError);
    expect(state).toEqual(copy);
  });
});

describe("damage", () => {
  const rules = defaultBattleRules;

  it("scales with creatures alive and attack against defense", () => {
    const state = setup("ranged");
    const hero = state.units.hero as BattleState["units"][string];
    const target = state.units["front-0"] as BattleState["units"][string];
    // 4 creatures × 6 attack × (1 + (6 - 2) × 0.05)
    expect(baseDamage(hero, target, 1, rules)).toBeCloseTo(4 * 6 * 1.2);
    expect(baseDamage({ ...hero, hpLeft: 40 }, target, 1, rules)).toBeCloseTo(6 * 1.2);
    expect(baseDamage(hero, { ...target, stats: { ...target.stats, defense: 10 } }, 1, rules)).toBeCloseTo(4 * 6 * 0.9);
    expect(baseDamage(hero, { ...target, stats: { ...target.stats, defense: 100 } }, 1, rules)).toBeCloseTo(
      4 * 6 * 0.3,
    );
  });

  it("stays within the spread and kills whole creatures", () => {
    const state = setup("ranged");
    const after = applyAction(state, { type: "attack", unit: "hero", target: "front-1" });
    const hit = after.log.find((e) => e.type === "damage");
    expect(hit?.type).toBe("damage");
    if (hit?.type !== "damage") return;
    expect(hit.amount).toBeGreaterThanOrEqual(Math.floor(28.8 * 0.9));
    expect(hit.amount).toBeLessThanOrEqual(Math.ceil(28.8 * 1.1));
    expect(after.units["front-1"]?.hpLeft).toBe(150 - hit.amount);
    expect(hit.killed).toBe(5 - Math.ceil((150 - hit.amount) / 30));
  });

  it("is the same for the same seed", () => {
    const a = applyAction(setup("melee"), { type: "attack", unit: "hero", target: "front-0" });
    const b = applyAction(setup("melee"), { type: "attack", unit: "hero", target: "front-0" });
    expect(a).toEqual(b);
  });

  it("never drops below the minimum", () => {
    const state = setup("melee", { stats: { hp: 40, attack: 0, defense: 2, speed: 9 }, count: 1 });
    const after = applyAction(state, { type: "attack", unit: "hero", target: "front-0" });
    expect(damageTo(after)["front-0"]).toBe(1);
  });
});

describe("attack kinds", () => {
  it("magic hits the whole row, softer", () => {
    const after = applyAction(setup("magic-area"), { type: "attack", unit: "hero", target: "back-2" });
    const hits = damageTo(after);
    expect(Object.keys(hits).sort()).toEqual(["back-0", "back-2"]);
    for (const amount of Object.values(hits)) {
      expect(amount).toBeGreaterThanOrEqual(Math.floor(28.8 * 0.6 * 0.9));
      expect(amount).toBeLessThanOrEqual(Math.ceil(28.8 * 0.6 * 1.1));
    }
  });

  it("piercing also hits the stack behind the target, at half", () => {
    const after = applyAction(setup("piercing"), { type: "attack", unit: "hero", target: "front-0" });
    const hits = damageTo(after);
    expect(Object.keys(hits).sort()).toEqual(["back-0", "front-0"]);
    expect(hits["back-0"]).toBeLessThan(hits["front-0"] ?? 0);
    const alone = applyAction(setup("piercing"), { type: "attack", unit: "hero", target: "front-1" });
    expect(Object.keys(damageTo(alone))).toEqual(["front-1"]); // nobody behind slot 1
  });

  it("assassins hit the back row harder than the front", () => {
    const back = damageTo(applyAction(setup("assassin"), { type: "attack", unit: "hero", target: "back-0" }));
    const front = damageTo(applyAction(setup("assassin"), { type: "attack", unit: "hero", target: "front-0" }));
    expect(back["back-0"]).toBeGreaterThan(front["front-0"] ?? 0);
  });

  it("logs deaths and ends the battle when the last stack falls", () => {
    let state = setup("ranged", { count: 40 });
    for (let i = 0; i < 50 && !state.result; i++) {
      const actor = currentUnit(state);
      if (!actor) break;
      const target = validTargets(state, actor.id)[0];
      state = applyAction(
        state,
        target ? { type: "attack", unit: actor.id, target } : { type: "skip", unit: actor.id },
      );
    }
    expect(state.result).toEqual({ winner: "a", reason: "eliminated" });
    expect(state.log.filter((e) => e.type === "death")).toHaveLength(4);
  });
});
