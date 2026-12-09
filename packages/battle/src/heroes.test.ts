import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type Ability, abilitySchema } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import {
  applyAction,
  canUseHero,
  createBattle,
  currentUnit,
  effectiveStat,
  InvalidActionError,
  InvalidBattleError,
} from "./battle";
import { replayBattle, toRecord, verifyReplay } from "./replay";
import { defaultBattleRules } from "./rules";
import { autoPlay, chooseAction, legalActions } from "./strategies";
import { unit } from "./test-fixtures";
import type { BattleInput, BattleState, HeroInput, UnitState } from "./types";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const library: Ability[] = JSON.parse(readFileSync(resolve(repoRoot, "content/abilities.json"), "utf8")).map(
  (a: unknown) => abilitySchema.parse(a),
);

const hero: HeroInput = {
  id: "hero-card",
  name: "Моховий вартовий",
  creatureId: "moss-sentinel",
  level: 3,
  bonus: { attack: 0.1, defense: 0.05 },
  ability: "rally",
};

function input(withHero: HeroInput | null = hero): BattleInput {
  return {
    sides: {
      a: {
        name: "A",
        units: [unit("a1", { stats: { hp: 40, attack: 6, defense: 3, speed: 9 } }), unit("a2", { slot: 1 })],
        ...(withHero ? { hero: withHero } : {}),
      },
      b: {
        name: "B",
        units: [unit("b1", { stats: { hp: 40, attack: 5, defense: 3, speed: 2 } }), unit("b2", { slot: 1 })],
      },
    },
  };
}
const start = (withHero: HeroInput | null = hero) => createBattle(input(withHero), 11, defaultBattleRules, library);
const u = (state: BattleState, id: string) => state.units[id] as UnitState;

describe("a side's hero", () => {
  it("gives every stack of its side its skill bonus for the whole battle", () => {
    const state = start();
    for (const id of ["a1", "a2"]) {
      expect(u(state, id).bonus).toEqual({ attack: 0.1, defense: 0.05 });
      expect(state.log).toContainEqual({ type: "bonus", unit: id, source: "hero", attack: 0.1, defense: 0.05 });
    }
    expect(u(state, "b1").bonus).toEqual({ attack: 0, defense: 0 });
    expect(effectiveStat(u(state, "a1"), "attack", state.rules)).toBeCloseTo(6 * 1.1, 9);
    const plain = start({ ...hero, bonus: { attack: 0, defense: 0 } });
    expect(plain.log.some((e) => e.type === "bonus" && e.source === "hero")).toBe(false);
  });

  it("uses its ability once per battle, as a move of its side", () => {
    const state = start();
    const actor = currentUnit(state) as UnitState;
    expect(actor.side).toBe("a");
    expect(canUseHero(state, actor.id)).toBe(true);
    expect(legalActions(state)[0]).toEqual({ type: "hero", unit: actor.id });

    const after = applyAction(state, { type: "hero", unit: actor.id });
    expect(after.log).toContainEqual({ type: "hero", side: "a", hero: hero.name, ability: "rally" });
    for (const id of ["a1", "a2"]) expect(u(after, id).statuses.map((s) => s.kind)).toContain("inspire");
    expect(after.heroAbilityUsed).toEqual({ a: true });
    // The ability event is the hero's, not the acting stack's.
    expect(after.log.some((e) => e.type === "ability" && e.unit === actor.id)).toBe(false);

    const again = autoPlay(after, { a: "aggressive", b: "aggressive" }, 40);
    expect(again.log.filter((e) => e.type === "hero")).toHaveLength(1);
    expect(again.moves.filter((m) => m.type === "hero")).toHaveLength(1);
  });

  it("is not there for the other side, nor for a side without a hero", () => {
    const state = start();
    const enemyTurn = Object.values(state.units).find((x) => x.side === "b") as UnitState;
    expect(canUseHero(state, enemyTurn.id)).toBe(false);
    const none = start(null);
    const actor = currentUnit(none) as UnitState;
    expect(canUseHero(none, actor.id)).toBe(false);
    expect(() => applyAction(none, { type: "hero", unit: actor.id })).toThrow(InvalidActionError);
  });

  it("refuses a hero with an unknown ability", () => {
    expect(() => createBattle(input({ ...hero, ability: "no-such" }), 1, defaultBattleRules, library)).toThrow(
      InvalidBattleError,
    );
  });

  it("is used by strategies, once, when they judge it worth a move", () => {
    for (const strategy of ["aggressive", "defensive"] as const) {
      const end = autoPlay(start(), { a: strategy, b: "aggressive" });
      expect(
        end.moves.filter((m) => m.type === "hero"),
        strategy,
      ).toHaveLength(1);
    }
    // A big enough effect beats an attack right away.
    const state = start();
    expect(chooseAction(state, "defensive").type).toBe("hero");
  });

  it("stays deterministic and replays exactly", () => {
    const first = autoPlay(start(), { a: "aggressive", b: "defensive" });
    const second = autoPlay(start(), { a: "aggressive", b: "defensive" });
    expect(second).toEqual(first);
    expect(verifyReplay(first)).toBe(true);
    expect(replayBattle(toRecord(first))).toEqual(first);
  });

  it("makes its side stronger than the same side without it", () => {
    const left = (h: HeroInput | null, seed: number) => {
      const end = autoPlay(createBattle(input(h), seed, defaultBattleRules, library), {
        a: "aggressive",
        b: "aggressive",
      });
      return Object.values(end.units)
        .filter((x) => x.side === "a")
        .reduce((sum, x) => sum + x.hpLeft, 0);
    };
    let withHero = 0;
    let without = 0;
    for (let seed = 1; seed <= 30; seed++) {
      withHero += left({ ...hero, bonus: { attack: 0.3, defense: 0.3 } }, seed);
      without += left(null, seed);
    }
    expect(withHero).toBeGreaterThan(without);
  });
});
