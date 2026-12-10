import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { creatureSchema } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import {
  advanceTurn,
  aliveCount,
  checkResult,
  createBattle,
  currentUnit,
  InvalidBattleError,
  skipTurn,
  unitFromCreature,
} from "./battle";
import { battleRulesSchema, defaultBattleRules } from "./rules";
import { sampleBattle, unit } from "./test-fixtures";
import type { BattleState } from "./types";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const readJson = (file: string) => JSON.parse(readFileSync(resolve(repoRoot, file), "utf8"));

function skipMany(state: BattleState, times: number): BattleState {
  let current = state;
  for (let i = 0; i < times && !current.result; i++) current = skipTurn(current);
  return current;
}

describe("content/battle/rules.json", () => {
  it("is valid and matches the engine defaults", () => {
    expect(battleRulesSchema.parse(readJson("content/battle/rules.json"))).toMatchObject(defaultBattleRules);
  });
});

describe("createBattle", () => {
  it("is deterministic: same input and seed, same state", () => {
    expect(createBattle(sampleBattle(), 42)).toEqual(createBattle(sampleBattle(), 42));
  });

  it("orders turns by speed, fastest first", () => {
    const state = createBattle(sampleBattle(), 1);
    const speeds = state.order.map((id) => state.units[id]?.stats.speed ?? 0);
    expect(speeds).toEqual([...speeds].sort((a, b) => b - a));
    expect(state.order).toHaveLength(5);
    expect(state.order.at(-1)).toBe("a-tank");
  });

  it("breaks speed ties with the seed, fairly", () => {
    const firstOfTie = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) firstOfTie.add(createBattle(sampleBattle(), seed).order[0] ?? "");
    // a-healer and b-scout both have speed 5: each goes first for some seeds.
    expect(firstOfTie).toEqual(new Set(["a-healer", "b-scout"]));
  });

  it("starts with full stacks and the first unit to act", () => {
    const state = createBattle(sampleBattle(), 7);
    expect(state.units["a-tank"]?.hpLeft).toBe(300);
    expect(currentUnit(state)?.id).toBe(state.order[0]);
    expect(state.log.map((e) => e.type)).toEqual(["battle_start", "round_start"]);
  });

  it("refuses broken line-ups", () => {
    const broken = (change: (input: ReturnType<typeof sampleBattle>) => void) => {
      const input = sampleBattle();
      change(input);
      return () => createBattle(input, 1);
    };
    expect(broken((i) => (i.sides.b.units = []))).toThrow(InvalidBattleError);
    expect(broken((i) => i.sides.b.units.push(unit("a-tank", { row: "back", slot: 2 })))).toThrow("duplicate");
    expect(broken((i) => i.sides.b.units.push(unit("b-x", { slot: 1 })))).toThrow("two units");
    expect(broken((i) => i.sides.b.units.push(unit("b-x", { slot: 3 })))).toThrow("slot");
    expect(broken((i) => i.sides.b.units.push(unit("b-x", { slot: 2, count: 0 })))).toThrow("count");
  });
});

describe("saving and resuming", () => {
  it("survives a JSON round trip and continues identically", () => {
    const state = skipMany(createBattle(sampleBattle(), 99), 7);
    const restored = JSON.parse(JSON.stringify(state)) as BattleState;
    expect(restored).toEqual(state);
    expect(skipMany(restored, 9)).toEqual(skipMany(state, 9));
  });
});

describe("turns and rounds", () => {
  it("starts a new round, with a fresh order, after everyone acted", () => {
    const state = skipMany(createBattle(sampleBattle(), 5), 5);
    expect(state.round).toBe(2);
    expect(state.log.filter((e) => e.type === "round_start")).toHaveLength(2);
  });

  it("ends in a draw after the last round", () => {
    const state = skipMany(createBattle(sampleBattle(), 5), 10_000);
    expect(state.result).toEqual({ winner: "draw", reason: "max_rounds" });
    expect(state.log.at(-1)).toEqual({ type: "battle_end", winner: "draw", reason: "max_rounds" });
    expect(() => skipTurn(state)).toThrow(InvalidBattleError);
  });

  it("ends when a side has no living stacks, and skips the dead", () => {
    const state = createBattle(sampleBattle(), 3);
    const next = structuredClone(state);
    for (const id of ["b-brute", "b-scout"]) {
      const target = next.units[id];
      if (target) target.hpLeft = 0;
    }
    expect(checkResult(next)).toEqual({ winner: "a", reason: "eliminated" });
    advanceTurn(next);
    expect(next.result).toEqual({ winner: "a", reason: "eliminated" });
  });

  it("does not change the state it was given", () => {
    const state = createBattle(sampleBattle(), 8);
    const copy = structuredClone(state);
    skipTurn(state);
    expect(state).toEqual(copy);
  });
});

describe("stacks", () => {
  it("count creatures alive from the hit points left", () => {
    const state = createBattle(sampleBattle(), 1);
    const gunner = { ...(state.units["a-gunner"] as NonNullable<(typeof state.units)[string]>) };
    expect(aliveCount(gunner)).toBe(5);
    gunner.hpLeft = 81;
    expect(aliveCount(gunner)).toBe(3);
    gunner.hpLeft = 0;
    expect(aliveCount(gunner)).toBe(0);
  });

  it("are built from creature content", () => {
    const creature = creatureSchema.parse(readJson("content/creatures/cog-gunner.json"));
    const stack = unitFromCreature(creature, { id: "card-1", count: 4, row: "back", slot: 0 });
    expect(stack).toMatchObject({
      creatureId: "cog-gunner",
      attackKind: "ranged",
      count: 4,
      abilities: ["spark-turret"],
    });
  });
});
