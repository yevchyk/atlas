import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type Ability, abilitySchema } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import {
  applyAction,
  createBattle,
  currentUnit,
  InvalidActionError,
  InvalidBattleError,
  skipTurn,
  usableAbilities,
} from "./battle";
import { defaultBattleRules } from "./rules";
import { unit } from "./test-fixtures";
import type { BattleState, UnitInput, UnitState } from "./types";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const library: Ability[] = JSON.parse(readFileSync(resolve(repoRoot, "content/abilities.json"), "utf8")).map(
  (a: unknown) => abilitySchema.parse(a),
);

function battle(a: UnitInput[], b: UnitInput[], abilities: Ability[] = library, seed = 5): BattleState {
  return createBattle(
    { sides: { a: { name: "A", units: a }, b: { name: "B", units: b } } },
    seed,
    defaultBattleRules,
    abilities,
  );
}
const u = (state: BattleState, id: string) => state.units[id] as UnitState;
const fast = { hp: 40, attack: 6, defense: 2, speed: 9 };
const slow = { hp: 50, attack: 4, defense: 2, speed: 1 };
const events = (state: BattleState, type: string) => state.log.filter((e) => e.type === type);

describe("shield-wall (battle start, neighbours)", () => {
  it("gives a shield scaled by the stack to neighbours in the same row, not to itself", () => {
    const state = battle(
      [
        unit("wall", { abilities: ["shield-wall"], slot: 1, count: 6, stats: slow }),
        unit("left", { slot: 0, stats: slow }),
        unit("right", { slot: 2, stats: slow }),
        unit("behind", { row: "back", slot: 1, stats: slow }),
      ],
      [unit("enemy", { stats: fast })],
    );
    for (const id of ["left", "right"])
      expect(u(state, id).statuses).toEqual([{ kind: "shield", turns: 3, power: 48 }]);
    expect(u(state, "wall").statuses).toEqual([]);
    expect(u(state, "behind").statuses).toEqual([]);
  });
});

describe("rally (battle start, all allies)", () => {
  it("inspires the whole squad", () => {
    const state = battle(
      [unit("captain", { abilities: ["rally"] }), unit("soldier", { slot: 1 })],
      [unit("enemy", { stats: fast })],
    );
    for (const id of ["captain", "soldier"]) expect(u(state, id).statuses[0]?.kind).toBe("inspire");
    expect(u(state, "enemy").statuses).toEqual([]);
  });
});

describe("rune-armor (on hit)", () => {
  it("hardens the stack after a hit, until its own next turn", () => {
    let state = battle(
      [
        unit("hero", { stats: fast, attackKind: "ranged" }),
        unit("hero-2", { slot: 1, stats: { ...fast, speed: 8 }, attackKind: "ranged" }),
      ],
      [unit("golem", { abilities: ["rune-armor"], stats: slow })],
    );
    state = applyAction(state, { type: "attack", unit: "hero", target: "golem" });
    expect(currentUnit(state)?.id).toBe("hero-2");
    expect(u(state, "golem").statuses).toEqual([{ kind: "armor", turns: 1, power: 0 }]);
    state = skipTurn(state); // golem's turn starts: the armor wears off
    expect(currentUnit(state)?.id).toBe("golem");
    expect(u(state, "golem").statuses).toEqual([]);
  });
});

describe("last-stand (on death)", () => {
  it("hits the enemy front row when the stack dies, scaled by its starting size", () => {
    let state = battle(
      [
        unit("hero", { stats: { ...fast, attack: 50 }, count: 20, attackKind: "ranged" }),
        unit("hero-2", { slot: 1, stats: slow, count: 3 }),
      ],
      [unit("martyr", { abilities: ["last-stand"], stats: { ...slow, hp: 10 }, count: 2 })],
    );
    state = applyAction(state, { type: "attack", unit: "hero", target: "martyr" });
    expect(u(state, "martyr").hpLeft).toBe(0);
    expect(events(state, "ability")).toEqual([{ type: "ability", unit: "martyr", ability: "last-stand" }]);
    expect(u(state, "hero").hpLeft).toBe(20 * 40 - 8);
    expect(u(state, "hero-2").hpLeft).toBe(3 * 50 - 8);
  });
});

describe("actives and energy", () => {
  it("need energy: one point per own turn", () => {
    let state = battle([unit("healer", { abilities: ["regrowth"], stats: fast })], [unit("enemy", { stats: slow })]);
    expect(u(state, "healer").energy).toBe(1);
    expect(usableAbilities(state, "healer")).toEqual([]);
    expect(() => applyAction(state, { type: "ability", unit: "healer", ability: "regrowth" })).toThrow(
      InvalidActionError,
    );
    state = skipTurn(skipTurn(skipTurn(skipTurn(state))));
    expect(currentUnit(state)?.id).toBe("healer");
    expect(u(state, "healer").energy).toBe(3);
    expect(usableAbilities(state, "healer")).toEqual(["regrowth"]);
  });

  it("regrowth heals the most wounded ally, never above full, and spends the energy", () => {
    let state = battle(
      [
        unit("healer", { abilities: ["regrowth"], stats: fast, count: 2 }),
        unit("tank", { slot: 1, stats: slow }),
        unit("scratched", { slot: 2, stats: slow }),
      ],
      [unit("enemy", { stats: { ...slow, speed: 0.5 } })],
    );
    (state.units.tank as UnitState).hpLeft = 200;
    (state.units.scratched as UnitState).hpLeft = 245;
    (state.units.healer as UnitState).energy = 3;
    state = applyAction(state, { type: "ability", unit: "healer", ability: "regrowth" });
    expect(u(state, "tank").hpLeft).toBe(224); // 12 × 2 creatures
    expect(u(state, "scratched").hpLeft).toBe(245);
    expect(u(state, "healer").energy).toBe(0);
    expect(events(state, "heal")).toEqual([{ type: "heal", unit: "tank", amount: 24, hpLeft: 224 }]);
  });

  it("spark-turret places a turret that shoots a random enemy each own turn", () => {
    let state = battle(
      [unit("gunner", { abilities: ["spark-turret"], stats: fast, count: 4 })],
      [unit("enemy", { stats: slow, count: 10 })],
    );
    (state.units.gunner as UnitState).energy = 3;
    state = applyAction(state, { type: "ability", unit: "gunner", ability: "spark-turret" });
    expect(u(state, "gunner").statuses).toEqual([{ kind: "turret", turns: 3, power: 20 }]);
    state = skipTurn(state); // enemy; then gunner's turn starts and the turret fires
    expect(currentUnit(state)?.id).toBe("gunner");
    expect(u(state, "enemy").hpLeft).toBe(500 - 20);
  });
});

describe("abilities are data", () => {
  it("a brand-new ability works from JSON alone", () => {
    const venom = abilitySchema.parse({
      id: "venom-cloud",
      name: "Отруйна хмара",
      description: "На початку бою труїть усіх ворогів.",
      kind: "passive",
      trigger: "battle-start",
      cost: 5,
      icon: "icon-venom",
      effect: { target: "enemies", action: "status", status: "poison", turns: 2, power: 3, scale: "perCreature" },
    });
    const state = battle(
      [unit("swamp", { abilities: ["venom-cloud"], count: 4 })],
      [unit("x", { stats: slow }), unit("y", { slot: 1, stats: slow })],
      [venom],
    );
    for (const id of ["x", "y"]) expect(u(state, id).statuses).toEqual([{ kind: "poison", turns: 2, power: 12 }]);
  });

  it("refuses units with abilities missing from the library", () => {
    expect(() => battle([unit("a", { abilities: ["nope"] })], [unit("b")])).toThrow(InvalidBattleError);
  });

  it("the content validator rejects inconsistent ability data", () => {
    const base = library[0] as Ability;
    expect(abilitySchema.safeParse({ ...base, kind: "active" }).success).toBe(false);
    expect(abilitySchema.safeParse({ ...base, effect: { ...base.effect, status: undefined } }).success).toBe(false);
  });

  it("battles with every content ability stay deterministic", () => {
    const squad = (side: string): UnitInput[] =>
      library.map((ability, i) =>
        unit(`${side}-${ability.id}`, {
          abilities: [ability.id],
          row: i < 3 ? "front" : "back",
          slot: i % 3,
          attackKind: i % 2 ? "ranged" : "melee",
        }),
      );
    const play = (seed: number) => {
      let state = battle(squad("a"), squad("b"), library, seed);
      for (let i = 0; i < 400 && !state.result; i++) {
        const actor = currentUnit(state) as UnitState;
        const [ability] = actor
          ? [actor.abilities.find((id) => state.abilities[id]?.kind === "active" && actor.energy >= 3)]
          : [];
        state = applyAction(
          state,
          ability ? { type: "ability", unit: actor.id, ability } : { type: "skip", unit: actor.id },
        );
      }
      return state;
    };
    expect(play(11)).toEqual(play(11));
  });
});
