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

  it("the log adds up: damage and healing explain every stack's hit points, every death is logged once", () => {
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
        const deaths = end.log.filter((e) => e.type === "death" && e.unit === u.id).length;
        expect(deaths, `${where}: deaths`).toBe(isAlive(u) ? 0 : 1);
      }
    }
  }, 60_000);

  it("a dead stack never dies again: after its death nothing happens to it but its own on-death abilities", () => {
    const toTheDead = new Set(["damage", "heal", "death", "status", "status_tick", "status_end", "shield_absorb"]);
    const broken: string[] = [];
    for (let seed = 1; seed <= SEEDS; seed++) {
      const end = playRandomly(seed, () => {});
      const dead = new Set<string>();
      for (const [i, event] of end.log.entries()) {
        const id = "unit" in event ? event.unit : undefined;
        if (id === undefined || !dead.has(id)) {
          if (event.type === "death") dead.add(event.unit);
          continue;
        }
        if (toTheDead.has(event.type) || event.type === "attack" || event.type === "skip" || event.type === "stunned") {
          broken.push(`seed ${seed}, event ${i}: ${event.type} for ${id}, which is dead`);
        }
        if (event.type === "ability" && end.abilities[event.ability]?.trigger !== "on-death") {
          broken.push(`seed ${seed}, event ${i}: ${id} used ${event.ability} while dead`);
        }
      }
    }
    expect(broken).toEqual([]);
  }, 60_000);

  it("every battle ends in time, once, with the winner still standing", () => {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const end = playRandomly(seed, (state) => {
        const where = `seed ${seed}, move ${state.moves.length}`;
        // The battle ends as soon as one side has no living stacks: nobody spends a turn in a decided battle.
        if (living(state, "a") === 0 || living(state, "b") === 0) {
          expect(state.result, `${where}: ended as soon as a side has no living stacks`).not.toBeNull();
        }
        if (state.result) return;
        const actor = currentUnit(state);
        expect(actor && isAlive(actor), `${where}: a living stack moves`).toBe(true);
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
 * Bugs these invariants found, kept as regression tests (the invariants above check the same in random
 * battles). For a new bug, `it.fails` keeps CI green while the bug is there and turns red once it is
 * fixed: then change it to a plain `it` and tighten the invariants above where they mention the bug.
 */
describe("fixed bugs", () => {
  it("a turret that kills the last enemy ends the battle at once", () => {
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
    // It used to be: b dead, but result null and a still had to spend a turn before the battle ended.
    expect(state.result).toEqual({ winner: "a", reason: "eliminated" });
    expect(currentUnit(state)).toBeNull();
    expect(state.log.at(-1)).toEqual({ type: "battle_end", winner: "a", reason: "eliminated" });
  });

  it("a turret owner killed by its victim's last stand does not get its turn", () => {
    // The gunner's turret kills a b stack, whose last stand kills the gunner. b still has a stack and a has
    // a2, so the battle goes on: the next turn is b's, not the dead gunner's.
    const lastStander = (id: string, slot: number, speed: number) =>
      unit(id, { slot, count: 1, abilities: ["last-stand"], stats: { hp: 5, attack: 1, defense: 0, speed } });
    const start = createBattle(
      {
        sides: {
          a: {
            name: "A",
            units: [
              unit("gunner", { count: 1, stats: { hp: 1, attack: 1, defense: 0, speed: 1 } }),
              unit("a2", { row: "back", stats: { hp: 40, attack: 1, defense: 0, speed: 5 } }),
            ],
          },
          b: { name: "B", units: [lastStander("b1", 0, 9), lastStander("b2", 1, 8)] },
        },
      },
      1,
      defaultBattleRules,
      library,
    );
    let state = withStatus(start, "gunner", { kind: "turret", turns: 3, power: 50 });
    for (const id of ["b1", "b2", "a2"]) state = applyAction(state, { type: "skip", unit: id });
    expect(state.log.some((e) => e.type === "death" && e.unit === "gunner")).toBe(true);
    expect(state.result).toBeNull();
    const next = currentUnit(state);
    expect(next && isAlive(next)).toBe(true);
    expect(next?.side).toBe("b");
  });

  it("a stack killed by a chain of last stands before a piercing hit reaches it dies only once", () => {
    // The lancer hits b-front, whose last stand kills a1; a1's last stand hits all of b (no b front left)
    // and kills b-back. The pierce must not hit the dead b-back again.
    const frail = { hp: 1, attack: 1, defense: 0, speed: 1 };
    const start = createBattle(
      {
        sides: {
          a: {
            name: "A",
            units: [
              unit("a-lancer", {
                attackKind: "piercing",
                count: 1,
                stats: { hp: 100, attack: 20, defense: 0, speed: 9 },
              }),
              unit("a1", { slot: 1, count: 3, abilities: ["last-stand"], stats: frail }),
            ],
          },
          b: {
            name: "B",
            units: [
              unit("b-front", { abilities: ["last-stand"], stats: frail }),
              unit("b-back", { row: "back", abilities: ["last-stand"], stats: frail }),
            ],
          },
        },
      },
      1,
      defaultBattleRules,
      library,
    );
    const state = applyAction(start, { type: "attack", unit: "a-lancer", target: "b-front" });
    expect(state.log.filter((e) => e.type === "death" && e.unit === "b-back")).toHaveLength(1);
    expect(state.log.filter((e) => e.type === "ability" && e.unit === "b-back")).toHaveLength(1);
    // Two last stands hit the lancer once each (4 × 5 creatures): b-front's and b-back's.
    expect(state.units["a-lancer"]?.hpLeft).toBe(100 - 20 - 20);
  });

  it("a stack killed by a chain of last stands during a row attack dies only once", () => {
    // The mage hits both b stacks. b1 dies and its last stand kills a1, whose last stand kills b2.
    // The row attack used to hit the dead b2 anyway, so b2 died again and its last stand fired twice.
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
    expect(state.log.filter((e) => e.type === "ability" && e.unit === "b2")).toHaveLength(1);
  });
});
