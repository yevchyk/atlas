import {
  aliveCount,
  applyAction,
  canUseHero,
  currentUnit,
  effectiveStat,
  isAlive,
  usableAbilities,
  validTargets,
} from "./battle";
import type { BattleAction, BattleState, SideId, Status, UnitState } from "./types";

/**
 * How a side plays when its player does not move in time (or chooses auto-battle).
 * - aggressive: the most damage right now;
 * - defensive: heal, shield, and remove the enemies that hurt most;
 * - focus-strongest: pile onto the most dangerous enemy stack;
 * - protect-temporary: defensive, but guard temporary creatures (they die for good).
 */
export const strategyIds = ["aggressive", "defensive", "focus-strongest", "protect-temporary"] as const;
export type StrategyId = (typeof strategyIds)[number];

/** Damage a stack can deal per turn: what the other side fears. */
function threat(state: BattleState, unit: UnitState): number {
  return aliveCount(unit) * effectiveStat(unit, "attack", state.rules);
}

/** Whether `enemy` can reach `ally` with its attacks (back-row allies are safe from melee while the front stands). */
function canReach(state: BattleState, enemy: UnitState, ally: UnitState): boolean {
  const rule = state.rules.attackKinds[enemy.attackKind];
  if (rule.reach === "any" || ally.row === "front") return true;
  return !Object.values(state.units).some((u) => u.side === ally.side && u.row === "front" && isAlive(u));
}

/** Rough worth of a status change, in hit points, from the point of view of `side`. */
function statusWorth(state: BattleState, unit: UnitState, status: Status, side: SideId): number {
  const rule = state.rules.statuses[status.kind];
  const friendly = unit.side === side;
  let value = 0;
  switch (rule.behavior) {
    case "dot":
      value = -status.power * status.turns;
      break;
    case "stun":
      value = -threat(state, unit) * status.turns;
      break;
    case "shield":
      value = status.power * 0.7;
      break;
    case "turret":
      value = status.power * status.turns;
      break;
    case "modifier":
      value =
        (threat(state, unit) * (rule.attack ?? 0) + aliveCount(unit) * unit.stats.defense * (rule.defense ?? 0)) *
        Math.min(status.turns, 3);
      break;
  }
  return friendly ? value : -value;
}

interface Outcome {
  enemyHpLost: number;
  /** Enemy attack power removed by killing creatures. */
  threatRemoved: number;
  /** Damage done to each enemy stack, by id. */
  damageTo: Map<string, number>;
  allyHpChange: number;
  /** Change in our temporary stacks' hit points. */
  temporaryHpChange: number;
  statusValue: number;
}

/** What an action would change, measured on a copy with the random spread switched off (expected values). */
function simulate(state: BattleState, action: BattleAction, side: SideId): Outcome {
  const probe = structuredClone({ ...state, log: [] });
  probe.rules.damage.spread = 0;
  const after = applyAction(probe, action);
  const outcome: Outcome = {
    enemyHpLost: 0,
    threatRemoved: 0,
    damageTo: new Map(),
    allyHpChange: 0,
    temporaryHpChange: 0,
    statusValue: 0,
  };
  for (const before of Object.values(probe.units)) {
    const now = after.units[before.id] as UnitState;
    const delta = now.hpLeft - before.hpLeft;
    if (before.side === side) {
      outcome.allyHpChange += delta;
      if (before.temporary) outcome.temporaryHpChange += delta;
    } else {
      outcome.enemyHpLost -= delta;
      outcome.damageTo.set(before.id, -delta);
      outcome.threatRemoved += (aliveCount(before) - aliveCount(now)) * effectiveStat(before, "attack", probe.rules);
    }
    for (const status of now.statuses) {
      const old = before.statuses.find((s) => s.kind === status.kind);
      if (old && old.turns >= status.turns && old.power >= status.power) continue;
      outcome.statusValue += statusWorth(after, now, status, side) - (old ? statusWorth(after, now, old, side) : 0);
    }
  }
  return outcome;
}

function score(state: BattleState, outcome: Outcome, strategy: StrategyId, side: SideId): number {
  const enemies = Object.values(state.units).filter((u) => u.side !== side && isAlive(u));
  switch (strategy) {
    case "aggressive":
      return outcome.enemyHpLost + outcome.threatRemoved * 2 + outcome.statusValue * 0.8 + outcome.allyHpChange * 0.4;
    case "defensive":
      return (
        outcome.threatRemoved * 6 + outcome.enemyHpLost * 0.3 + outcome.allyHpChange * 1.5 + outcome.statusValue * 1.5
      );
    case "focus-strongest": {
      const strongest = Math.max(1, ...enemies.map((u) => threat(state, u)));
      let focused = 0;
      for (const [id, damage] of outcome.damageTo) {
        const enemy = state.units[id] as UnitState;
        focused += damage * (threat(state, enemy) / strongest) ** 2;
      }
      return focused * 2 + outcome.threatRemoved + outcome.statusValue * 0.6 + outcome.allyHpChange * 0.5;
    }
    case "protect-temporary": {
      const temporaries = Object.values(state.units).filter((u) => u.side === side && u.temporary && isAlive(u));
      let guard = 0;
      for (const [id, damage] of outcome.damageTo) {
        const enemy = state.units[id] as UnitState;
        if (temporaries.some((t) => canReach(state, enemy, t))) guard += damage;
      }
      return (
        outcome.threatRemoved * 4 +
        guard * 1.5 +
        outcome.enemyHpLost * 0.2 +
        outcome.allyHpChange +
        outcome.temporaryHpChange * 2 +
        outcome.statusValue * 1.2
      );
    }
  }
}

/** Every legal action for the unit whose turn it is, in a fixed order (hero, abilities, attacks, skip). */
export function legalActions(state: BattleState): BattleAction[] {
  const unit = currentUnit(state);
  if (!unit) return [];
  return [
    ...(canUseHero(state, unit.id) ? [{ type: "hero", unit: unit.id } as BattleAction] : []),
    ...usableAbilities(state, unit.id)
      .sort()
      .map((ability): BattleAction => ({ type: "ability", unit: unit.id, ability })),
    ...validTargets(state, unit.id).map((target): BattleAction => ({ type: "attack", unit: unit.id, target })),
    { type: "skip", unit: unit.id },
  ];
}

/**
 * The action a strategy takes for the unit whose turn it is. Pure and deterministic: it uses no randomness
 * of its own and judges actions by expected values, so it never peeks at the next random roll.
 */
export function chooseAction(state: BattleState, strategy: StrategyId): BattleAction {
  const unit = currentUnit(state);
  if (!unit) throw new Error("the battle is over");
  let best: BattleAction = { type: "skip", unit: unit.id };
  let bestScore = 0;
  for (const action of legalActions(state)) {
    if (action.type === "skip") continue;
    const value = score(state, simulate(state, action, unit.side), strategy, unit.side);
    if (value > bestScore + 1e-9) {
      best = action;
      bestScore = value;
    }
  }
  return best;
}

/** Plays the battle to the end with a strategy for each side. */
export function autoPlay(state: BattleState, strategies: Record<SideId, StrategyId>, maxActions = 10_000): BattleState {
  let current = state;
  for (let i = 0; i < maxActions && !current.result; i++) {
    const unit = currentUnit(current);
    if (!unit) break;
    current = applyAction(current, chooseAction(current, strategies[unit.side]));
  }
  return current;
}
