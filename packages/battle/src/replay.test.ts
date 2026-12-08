import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type Ability, abilitySchema, createRng } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { applyAction, createBattle, InvalidActionError } from "./battle";
import { type BattleRecord, replayBattle, replaySteps, toRecord, verifyReplay } from "./replay";
import { defaultBattleRules } from "./rules";
import { autoPlay, type StrategyId, strategyIds } from "./strategies";
import { randomSquad } from "./test-fixtures";
import type { BattleState } from "./types";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const library: Ability[] = JSON.parse(readFileSync(resolve(repoRoot, "content/abilities.json"), "utf8")).map(
  (a: unknown) => abilitySchema.parse(a),
);

function playedBattle(seed: number): BattleState {
  const rng = createRng(seed * 7919);
  const start = createBattle(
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
  const pick = () => strategyIds[rng.int(0, strategyIds.length - 1)] as StrategyId;
  return autoPlay(start, { a: pick(), b: pick() });
}

describe("replay", () => {
  it("100 random battles replay to the identical log and result", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const battle = playedBattle(seed);
      const replayed = replayBattle(toRecord(battle));
      expect(replayed.log, `seed ${seed}`).toEqual(battle.log);
      expect(replayed.result, `seed ${seed}`).toEqual(battle.result);
    }
  }, 120_000);

  it("works from a record that went through JSON (what the server stores)", () => {
    const battle = playedBattle(4242);
    const record = JSON.parse(JSON.stringify(toRecord(battle))) as BattleRecord;
    expect(replayBattle(record)).toEqual(battle);
    expect(verifyReplay(battle)).toBe(true);
  });

  it("cuts the battle into steps whose events add up to the whole log", () => {
    const battle = playedBattle(77);
    const steps = replaySteps(toRecord(battle));
    expect(steps).toHaveLength(battle.moves.length + 1);
    expect(steps[0]?.action).toBeNull();
    expect(steps.flatMap((s) => s.events)).toEqual(battle.log);
    expect(steps.at(-1)?.state.result).toEqual(battle.result);
    for (const [i, step] of steps.slice(1).entries()) expect(step.action).toEqual(battle.moves[i]);
  });

  it("refuses a tampered record", () => {
    const battle = playedBattle(9);
    const record = toRecord(battle);
    const attack = record.moves.findIndex((m) => m.type === "attack");
    record.moves[attack] = { type: "attack", unit: record.moves[attack]?.unit ?? "", target: "somebody-else" };
    expect(() => replayBattle(record)).toThrow(InvalidActionError);
  });

  it("keeps the moves in the state as they are played", () => {
    let state = createBattle(
      {
        sides: {
          a: { name: "A", units: randomSquad("a", 1, library) },
          b: { name: "B", units: randomSquad("b", 2, library) },
        },
      },
      1,
      defaultBattleRules,
      library,
    );
    expect(state.moves).toEqual([]);
    const unit = state.order[state.turn] as string;
    state = applyAction(state, { type: "skip", unit });
    expect(state.moves).toEqual([{ type: "skip", unit }]);
  });
});
