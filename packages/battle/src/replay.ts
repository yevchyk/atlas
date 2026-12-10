import type { Ability } from "@atlas/shared";
import { applyAction, createBattle } from "./battle";
import type { BattleRules } from "./rules";
import type { BattleAction, BattleEvent, BattleInput, BattleState } from "./types";

/**
 * Everything needed to replay a battle: the line-up, the seed, the rules and abilities it ran by,
 * and the moves. The server stores this; the client rebuilds the whole battle from it for the
 * animated replay — no video, no per-roll storage.
 */
export interface BattleRecord {
  version: 1;
  input: BattleInput;
  seed: number;
  rules: BattleRules;
  abilities: Ability[];
  moves: BattleAction[];
}

export function toRecord(state: BattleState): BattleRecord {
  return structuredClone({
    version: 1,
    input: state.input,
    seed: state.seed,
    rules: state.rules,
    abilities: Object.values(state.abilities).sort((a, b) => a.id.localeCompare(b.id)),
    moves: state.moves,
  });
}

/** Rebuilds a battle from its record. Throws if a move is not legal at its point (a tampered record). */
export function replayBattle(record: BattleRecord): BattleState {
  let state = createBattle(record.input, record.seed, record.rules, record.abilities);
  for (const move of record.moves) state = applyAction(state, move);
  return state;
}

export interface ReplayStep {
  /** The move that caused these events; null for what happens before the first move. */
  action: BattleAction | null;
  events: BattleEvent[];
  /** The battle right after this step, for drawing it. */
  state: BattleState;
}

/** The replay cut into steps, one per move, each with the events it produced: what an animation plays. */
export function replaySteps(record: BattleRecord): ReplayStep[] {
  let state = createBattle(record.input, record.seed, record.rules, record.abilities);
  const steps: ReplayStep[] = [{ action: null, events: [...state.log], state }];
  for (const move of record.moves) {
    const before = state.log.length;
    state = applyAction(state, move);
    steps.push({ action: move, events: state.log.slice(before), state });
  }
  return steps;
}

/** True when replaying the battle's own record gives exactly the same battle. */
export function verifyReplay(state: BattleState): boolean {
  return JSON.stringify(replayBattle(toRecord(state))) === JSON.stringify(state);
}
