import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type Ability, abilitySchema, createRng } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { aliveCount, applyAction, createBattle, currentUnit, InvalidActionError, isAlive, withStatus } from "./battle";
import { defaultBattleRules } from "./rules";
import { legalActions } from "./strategies";
import { randomSquad, unit } from "./test-fixtures";
import type { BattleAction, BattleState, SideId } from "./types";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const library: Ability[] = JSON.parse(readFileSync(resolve(repoRoot, "content/abilities.json"), "utf8")).map(
  (a: unknown) => abilitySchema.parse(a),
);

function randomBattle(seed: number): BattleState {
  return createBattle(
    {
      sides: {
        a: { name: "A", units: randomSquad("a", seed * 2, library) },
        b: { name: "B", units: randomSquad("b", seed * 2 + 1, library) },
      },
    },
    seed,
    defaultBattleRules,
    library,
  );
}

/** Plays random legal actions (unlike strategies, which only pick sensible ones); calls `check` on every state. */
function playRandomly(seed: number, check: (state: BattleState, before: BattleState | null) => void): BattleState {
  const rng = createRng(seed * 104_729);
  let state = randomBattle(seed);
  check(state, null);
  while (!state.result) {
    const actions = legalActions(state);
    const next = applyAction(state, actions[rng.int(0, actions.length - 1)] as BattleAction);
    check(next, state);
    state = next;
  }
  return state;
}

const living = (state: BattleState, side: SideId) =>
  Object.values(state.units).filter((u) => u.side === side && isAlive(u)).length;

const SEEDS = 100;

describe("invariants of random battles", () => {
  it("stacks stay within their hit points and status limits; the dead stay dead", () => {
    const broken: string[] = [];
    for (let seed = 1; seed <= SEEDS; seed++) {
      playRandomly(seed, (state, before) => {
        for (const u of Object.values(state.units)) {
          const must = (ok: boolean, rule: string) => {
            if (!ok) broken.push(`seed ${seed}, move ${state.moves.length}, ${u.id}: ${rule}`);
          };
          must(Number.isInteger(u.hpLeft) && u.hpLeft >= 0 && u.hpLeft <= u.count * u.stats.hp, `hp ${u.hpLeft}`);
          must(aliveCount(u) <= u.count, "more creatures than at the start");
          must(u.energy >= 0, `energy ${u.energy}`);
          must(new Set(u.statuses.map((s) => s.kind)).size === u.statuses.length, "duplicate status");
          for (const s of u.statuses) {
            must(s.turns >= 1 && s.turns <= state.rules.statuses[s.kind].maxTurns, `${s.kind} for ${s.turns} turns`);
          }
          must(isAlive(u) || u.statuses.length === 0, "dead with statuses");
          const earlier = before?.units[u.id];
          must(!earlier || isAlive(earlier) || !isAlive(u), "came back to life");
        }
      });
    }
    expect(broken).toEqual([]);
  }, 60_000);

  it("the log adds up: damage and healing explain every stack's hit points, every death is logged", () => {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const end = playRandomly(seed, () => {});
      for (const u of Object.values(end.units)) {
        const where = `seed ${seed}, ${u.id}`;
        let hp = u.count * u.stats.hp;
        for (const event of end.log) {
          if ((event.type !== "damage" && event.type !== "heal") || event.unit !== u.id) continue;
          hp = event.type === "damage" ? Math.max(0, hp - event.amount) : hp + event.amount;
          expect(event.hpLeft, where).toBe(hp);
        }
        expect(u.hpLeft, where).toBe(hp);
        // "At least once" rather than "exactly once": see the known bugs below.
        const died = end.log.some((e) => e.type === "death" && e.unit === u.id);
        expect(died, where).toBe(!isAlive(u));
      }
    }
  }, 60_000);

  it("every battle ends in time, once, with the winner still standing", () => {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const end = playRandomly(seed, (state) => {
        if (state.result) return;
        const actor = currentUnit(state);
        expect(actor && isAlive(actor), `seed ${seed}, move ${state.moves.length}: a living stack moves`).toBe(true);
      });
      const a = living(end, "a") > 0;
      const b = living(end, "b") > 0;
      expect(end.result?.winner, `seed ${seed}`).toBe(a === b ? "draw" : a ? "a" : "b");
      expect(end.round, `seed ${seed}`).toBeLessThanOrEqual(end.maxRounds + 1);
      expect(end.log.filter((e) => e.type === "battle_end").length, `seed ${seed}`).toBe(1);
      expect(end.log.at(-1)?.type, `seed ${seed}`).toBe("battle_end");
    }
  }, 60_000);

  it("refused actions leave the state untouched", () => {
    const state = randomBattle(12);
    const copy = structuredClone(state);
    const actor = currentUnit(state) as NonNullable<ReturnType<typeof currentUnit>>;
    const other = Object.keys(state.units).find((id) => id !== actor.id) as string;
    const refused: BattleAction[] = [
      { type: "skip", unit: other },
      { type: "attack", unit: actor.id, target: actor.id },
      { type: "attack", unit: actor.id, target: "nobody" },
      { type: "ability", unit: actor.id, ability: "nothing" },
      { type: "hero", unit: actor.id },
    ];
    for (const action of refused) expect(() => applyAction(state, action)).toThrow(InvalidActionError);
    expect(state).toEqual(copy);
  });
});

/**
 * Bugs these invariants found. `it.fails` keeps CI green while the bug is there and turns red once it is
 * fixed: then change it to a plain `it` and tighten the invariants above where they mention the bug.
 */
describe("known bugs", () => {
  it.fails("a turret that kills the last enemy ends the battle at once", () => {
    const start = createBattle(
      {
        sides: {
          a: { name: "A", units: [unit("a", { stats: { hp: 40, attack: 5, defense: 3, speed: 1 } })] },
          b: { name: "B", units: [unit("b", { count: 1, stats: { hp: 5, attack: 1, defense: 0, speed: 9 } })] },
        },
      },
      1,
    );
    const armed = withStatus(start, "a", { kind: "turret", turns: 3, power: 50 });
    const state = applyAction(armed, { type: "skip", unit: "b" });
    // Today: b is dead, but result is null and a still has to spend a turn before the battle ends.
    expect(state.result).toEqual({ winner: "a", reason: "eliminated" });
  });

  it.fails("a stack killed by a chain of last stands during a row attack dies only once", () => {
    // The mage hits both b stacks. b1 dies and its last stand kills a1, whose last stand kills b2;
    // then the row attack still hits the dead b2, so b2 dies again and its last stand fires twice.
    const frail = { hp: 1, attack: 1, defense: 0, speed: 1 };
    const start = createBattle(
      {
        sides: {
          a: {
            name: "A",
            units: [
              unit("a-mage", { row: "back", attackKind: "magic-area", stats: { ...frail, attack: 20, speed: 9 } }),
              unit("a1", { count: 3, abilities: ["last-stand"], stats: frail }),
            ],
          },
          b: {
            name: "B",
            units: [
              unit("b1", { slot: 0, abilities: ["last-stand"], stats: frail }),
              unit("b2", { slot: 1, abilities: ["last-stand"], stats: frail }),
            ],
          },
        },
      },
      1,
      defaultBattleRules,
      library,
    );
    const state = applyAction(start, { type: "attack", unit: "a-mage", target: "b1" });
    expect(state.log.filter((e) => e.type === "death" && e.unit === "b2")).toHaveLength(1);
  });
});
