import { describe, expect, it } from "vitest";
import { applyAction, createBattle, currentUnit, effectiveStat, skipTurn, withStatus } from "./battle";
import { defaultBattleRules } from "./rules";
import { unit } from "./test-fixtures";
import type { BattleState, UnitState } from "./types";

/** Hero (speed 9) acts first, then the dummy (speed 1). One stack each, plenty of HP. */
function duel(): BattleState {
  return createBattle(
    {
      sides: {
        a: {
          name: "A",
          units: [unit("hero", { stats: { hp: 40, attack: 6, defense: 2, speed: 9 }, count: 5, attackKind: "ranged" })],
        },
        b: { name: "B", units: [unit("dummy", { stats: { hp: 50, attack: 4, defense: 4, speed: 1 }, count: 10 })] },
      },
    },
    77,
  );
}

const u = (state: BattleState, id: string) => state.units[id] as UnitState;
const statusOf = (state: BattleState, id: string, kind: string) => u(state, id).statuses.find((s) => s.kind === kind);
/** Skips until it is `id`'s turn again (one full turn of `id` passes in between when called after its turn). */
const skipUntil = (state: BattleState, id: string): BattleState => {
  let s = state;
  for (let i = 0; i < 10 && currentUnit(s)?.id !== id; i++) s = skipTurn(s);
  return s;
};

describe("damage over time", () => {
  it("poison hurts at the start of the stack's turn, for its duration, then ends", () => {
    let state = withStatus(duel(), "dummy", { kind: "poison", turns: 2, power: 15 });
    state = skipTurn(state); // hero → dummy's turn starts: tick 1
    expect(u(state, "dummy").hpLeft).toBe(500 - 15);
    expect(statusOf(state, "dummy", "poison")?.turns).toBe(1);
    state = skipUntil(skipTurn(state), "hero");
    state = skipTurn(state); // dummy's next turn: tick 2, then it ends
    expect(u(state, "dummy").hpLeft).toBe(500 - 30);
    expect(statusOf(state, "dummy", "poison")).toBeUndefined();
    expect(state.log.filter((e) => e.type === "status_tick")).toHaveLength(2);
    expect(state.log.some((e) => e.type === "status_end" && e.status === "poison")).toBe(true);
  });

  it("can kill a stack before it acts, and win the battle", () => {
    let state = withStatus(duel(), "dummy", { kind: "burn", turns: 1, power: 10_000 });
    state = skipTurn(state);
    expect(u(state, "dummy").hpLeft).toBe(0);
    expect(state.result).toEqual({ winner: "a", reason: "eliminated" });
  });

  it("goes through shields", () => {
    let state = withStatus(duel(), "dummy", { kind: "shield", turns: 3, power: 100 });
    state = withStatus(state, "dummy", { kind: "poison", turns: 1, power: 20 });
    state = skipTurn(state);
    expect(u(state, "dummy").hpLeft).toBe(480);
    expect(statusOf(state, "dummy", "shield")?.power).toBe(100);
  });
});

describe("stun", () => {
  it("makes the stack lose its turn", () => {
    let state = withStatus(duel(), "dummy", { kind: "stun", turns: 1, power: 0 });
    state = skipTurn(state); // hero skips → dummy stunned → straight to round 2, hero again
    expect(currentUnit(state)?.id).toBe("hero");
    expect(state.round).toBe(2);
    expect(state.log.some((e) => e.type === "stunned" && e.unit === "dummy")).toBe(true);
    state = skipTurn(state);
    expect(currentUnit(state)?.id).toBe("dummy"); // the stun is over
  });
});

describe("shield", () => {
  it("absorbs attack damage until it breaks", () => {
    let state = withStatus(duel(), "dummy", { kind: "shield", turns: 3, power: 10 });
    state = applyAction(state, { type: "attack", unit: "hero", target: "dummy" });
    const absorb = state.log.find((e) => e.type === "shield_absorb");
    const hit = state.log.find((e) => e.type === "damage");
    expect(absorb).toMatchObject({ unit: "dummy", amount: 10 });
    expect(statusOf(state, "dummy", "shield")).toBeUndefined();
    expect(hit?.type === "damage" ? hit.amount + 10 : 0).toBeGreaterThan(10);
  });

  it("takes the whole hit when strong enough", () => {
    let state = withStatus(duel(), "dummy", { kind: "shield", turns: 3, power: 1000 });
    state = applyAction(state, { type: "attack", unit: "hero", target: "dummy" });
    expect(u(state, "dummy").hpLeft).toBe(500);
    expect(state.log.some((e) => e.type === "damage")).toBe(false);
  });
});

describe("modifiers", () => {
  it("rage raises attack and lowers defense; armor raises defense", () => {
    const rules = defaultBattleRules;
    const state = withStatus(withStatus(duel(), "hero", { kind: "rage", turns: 2, power: 0 }), "dummy", {
      kind: "armor",
      turns: 2,
      power: 0,
    });
    expect(effectiveStat(u(state, "hero"), "attack", rules)).toBeCloseTo(6 * 1.3);
    expect(effectiveStat(u(state, "hero"), "defense", rules)).toBeCloseTo(2 * 0.7);
    expect(effectiveStat(u(state, "dummy"), "defense", rules)).toBeCloseTo(4 * 1.5);
  });

  it("change the damage dealt", () => {
    const plain = applyAction(duel(), { type: "attack", unit: "hero", target: "dummy" });
    const raging = applyAction(withStatus(duel(), "hero", { kind: "rage", turns: 2, power: 0 }), {
      type: "attack",
      unit: "hero",
      target: "dummy",
    });
    const dealt = (s: BattleState) => 500 - u(s, "dummy").hpLeft;
    expect(dealt(raging)).toBeGreaterThan(dealt(plain));
  });
});

describe("re-applying", () => {
  it("refreshes instead of stacking, and respects the maximum duration", () => {
    let state = withStatus(duel(), "dummy", { kind: "poison", turns: 2, power: 10 });
    state = withStatus(state, "dummy", { kind: "poison", turns: 1, power: 25 });
    expect(u(state, "dummy").statuses).toEqual([{ kind: "poison", turns: 2, power: 25 }]);
    state = withStatus(state, "dummy", { kind: "poison", turns: 99, power: 5 });
    expect(statusOf(state, "dummy", "poison")).toEqual({ kind: "poison", turns: 5, power: 25 });
  });

  it("ignores dead stacks and clears statuses on death", () => {
    let state = withStatus(duel(), "dummy", { kind: "poison", turns: 3, power: 10_000 });
    state = skipTurn(state);
    expect(u(state, "dummy").statuses).toEqual([]);
    const after = withStatus(state, "dummy", { kind: "rage", turns: 2, power: 0 });
    expect(u(after, "dummy").statuses).toEqual([]);
  });
});
