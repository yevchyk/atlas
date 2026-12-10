import { type Creature, createRng } from "@atlas/shared";
import { type BattleRules, defaultBattleRules } from "./rules";
import {
  type BattleEvent,
  type BattleInput,
  type BattleResult,
  type BattleState,
  type Row,
  type SideId,
  sideIds,
  type UnitInput,
  type UnitState,
} from "./types";

export class InvalidBattleError extends Error {}

/** Creatures alive in a stack. */
export function aliveCount(unit: UnitState): number {
  return unit.hpLeft <= 0 ? 0 : Math.ceil(unit.hpLeft / unit.stats.hp);
}

export function isAlive(unit: UnitState): boolean {
  return unit.hpLeft > 0;
}

export function unitsOf(state: BattleState, side: SideId): UnitState[] {
  return Object.values(state.units).filter((u) => u.side === side);
}

export function aliveUnits(state: BattleState, side: SideId): UnitState[] {
  return unitsOf(state, side).filter(isAlive);
}

/** Builds the stack for a creature from content. */
export function unitFromCreature(
  creature: Creature,
  placement: { id: string; count: number; row: Row; slot: number; temporary?: boolean },
): UnitInput {
  return {
    id: placement.id,
    creatureId: creature.id,
    name: creature.name,
    count: placement.count,
    stats: { ...creature.stats },
    attackKind: creature.attack,
    element: creature.element,
    faction: creature.faction,
    role: creature.role,
    abilities: [...creature.abilities],
    temporary: placement.temporary ?? false,
    row: placement.row,
    slot: placement.slot,
  };
}

function validate(input: BattleInput, rules: BattleRules): void {
  const ids = new Set<string>();
  for (const side of sideIds) {
    const units = input.sides[side]?.units ?? [];
    if (units.length === 0) throw new InvalidBattleError(`side ${side} has no units`);
    const places = new Set<string>();
    for (const unit of units) {
      if (ids.has(unit.id)) throw new InvalidBattleError(`duplicate unit id ${unit.id}`);
      ids.add(unit.id);
      if (!Number.isInteger(unit.count) || unit.count < 1)
        throw new InvalidBattleError(`unit ${unit.id}: count must be ≥ 1`);
      if (unit.stats.hp < 1) throw new InvalidBattleError(`unit ${unit.id}: hp must be ≥ 1`);
      if (!Number.isInteger(unit.slot) || unit.slot < 0 || unit.slot >= rules.slotsPerRow) {
        throw new InvalidBattleError(`unit ${unit.id}: slot ${unit.slot} outside 0..${rules.slotsPerRow - 1}`);
      }
      const place = `${unit.row}:${unit.slot}`;
      if (places.has(place)) throw new InvalidBattleError(`side ${side}: two units in ${place}`);
      places.add(place);
    }
  }
}

/**
 * Turn order for a round: faster stacks first; equal speeds in an order drawn from the battle's RNG,
 * so ties are fair but the same seed always gives the same order.
 */
function roundOrder(state: BattleState): string[] {
  const rng = createRng(state.rng);
  const alive = Object.values(state.units).filter(isAlive);
  const keyed = alive
    .sort((a, b) => a.id.localeCompare(b.id)) // a stable base before drawing tie-breakers
    .map((unit) => ({ id: unit.id, speed: unit.stats.speed, tie: rng.next() }));
  state.rng = rng.state();
  keyed.sort((a, b) => b.speed - a.speed || a.tie - b.tie);
  return keyed.map((k) => k.id);
}

function push(state: BattleState, event: BattleEvent): void {
  state.log.push(event);
}

/** Who has won, if anyone: a side with no living units loses; running out of rounds is a draw. */
export function checkResult(state: BattleState): BattleResult | null {
  const aAlive = aliveUnits(state, "a").length > 0;
  const bAlive = aliveUnits(state, "b").length > 0;
  if (!aAlive && !bAlive) return { winner: "draw", reason: "eliminated" };
  if (!aAlive) return { winner: "b", reason: "eliminated" };
  if (!bAlive) return { winner: "a", reason: "eliminated" };
  if (state.round > state.maxRounds) return { winner: "draw", reason: "max_rounds" };
  return null;
}

function startRound(state: BattleState): void {
  state.order = roundOrder(state);
  state.turn = 0;
  push(state, { type: "round_start", round: state.round, order: [...state.order] });
}

/** Moves `turn` to the next living unit, starting new rounds as needed, and ends the battle when decided. */
export function advanceTurn(state: BattleState): void {
  for (;;) {
    const result = checkResult(state);
    if (result) {
      state.result = result;
      push(state, { type: "battle_end", ...result });
      return;
    }
    if (state.turn >= state.order.length) {
      state.round += 1;
      if (state.round > state.maxRounds) continue; // checkResult ends it as a draw
      startRound(state);
      continue;
    }
    const id = state.order[state.turn];
    const unit = id ? state.units[id] : undefined;
    if (unit && isAlive(unit)) return;
    state.turn += 1;
  }
}

/** Starts a battle. Pure: the same input and seed always give the same state. */
export function createBattle(input: BattleInput, seed: number, rules: BattleRules = defaultBattleRules): BattleState {
  validate(input, rules);
  const units: Record<string, UnitState> = {};
  for (const side of sideIds) {
    for (const unit of input.sides[side].units) {
      units[unit.id] = { ...structuredClone(unit), side, hpLeft: unit.count * unit.stats.hp };
    }
  }
  const state: BattleState = {
    version: 1,
    seed: seed >>> 0,
    rng: seed >>> 0,
    round: 1,
    maxRounds: rules.maxRounds,
    order: [],
    turn: 0,
    sideNames: { a: input.sides.a.name, b: input.sides.b.name },
    units,
    context: { ...(input.context ?? {}) },
    result: null,
    log: [],
  };
  push(state, { type: "battle_start", seed: state.seed });
  startRound(state);
  advanceTurn(state);
  return state;
}

/** The unit whose turn it is, or null when the battle is over. */
export function currentUnit(state: BattleState): UnitState | null {
  if (state.result) return null;
  const id = state.order[state.turn];
  return id ? (state.units[id] ?? null) : null;
}

/** Ends the current unit's turn without acting. Returns a new state; the old one is untouched. */
export function skipTurn(state: BattleState): BattleState {
  const unit = currentUnit(state);
  if (!unit) throw new InvalidBattleError("the battle is over");
  const next = structuredClone(state);
  push(next, { type: "skip", unit: unit.id });
  next.turn += 1;
  advanceTurn(next);
  return next;
}
