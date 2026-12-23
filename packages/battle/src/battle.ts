import { type Ability, type Creature, createRng } from "@atlas/shared";
import { type BattleRules, defaultBattleRules } from "./rules";
import {
  type BattleAction,
  type BattleEvent,
  type BattleInput,
  type BattleResult,
  type BattleState,
  type HeroInput,
  otherSide,
  type Row,
  type SideId,
  type Status,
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

function validate(input: BattleInput, rules: BattleRules, abilities: ReadonlyMap<string, Ability>): void {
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
      for (const ability of unit.abilities) {
        if (!abilities.has(ability)) throw new InvalidBattleError(`unit ${unit.id}: unknown ability ${ability}`);
      }
      const place = `${unit.row}:${unit.slot}`;
      if (places.has(place)) throw new InvalidBattleError(`side ${side}: two units in ${place}`);
      places.add(place);
    }
    const hero = input.sides[side]?.hero;
    if (hero?.ability && !abilities.has(hero.ability)) {
      throw new InvalidBattleError(`hero ${hero.id}: unknown ability ${hero.ability}`);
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
    // The start of a turn can decide the battle (a turret shot kills the last enemy): then nobody moves.
    if (unit && isAlive(unit) && startOfTurn(state, unit) && !checkResult(state)) return;
    state.turn += 1;
  }
}

/** Starts a battle. Pure: the same input and seed always give the same state. */
export function createBattle(
  input: BattleInput,
  seed: number,
  rules: BattleRules = defaultBattleRules,
  library: readonly Ability[] = [],
): BattleState {
  const byId = new Map(library.map((a) => [a.id, a]));
  validate(input, rules, byId);
  const units: Record<string, UnitState> = {};
  const abilities: Record<string, Ability> = {};
  for (const side of sideIds) {
    for (const unit of input.sides[side].units) {
      units[unit.id] = {
        ...structuredClone(unit),
        side,
        hpLeft: unit.count * unit.stats.hp,
        statuses: [],
        energy: 0,
        bonus: { attack: 0, defense: 0 },
      };
      for (const id of unit.abilities) abilities[id] = structuredClone(byId.get(id) as Ability);
    }
    const heroAbility = input.sides[side].hero?.ability;
    if (heroAbility) abilities[heroAbility] = structuredClone(byId.get(heroAbility) as Ability);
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
    rules: structuredClone(rules),
    abilities,
    input: structuredClone(input),
    moves: [],
    heroAbilityUsed: {},
  };
  push(state, { type: "battle_start", seed: state.seed });
  applyLastingBonuses(state);
  for (const unit of Object.values(state.units).sort((a, b) => a.id.localeCompare(b.id))) {
    firePassives(state, unit, "battle-start");
  }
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
  return applyAction(state, { type: "skip", unit: unit.id });
}

/** An action that the rules do not allow right now. The state is unchanged. */
export class InvalidActionError extends Error {}

/** Enemy stacks this unit may attack now, by its attack kind's reach. */
export function validTargets(state: BattleState, unitId: string): string[] {
  const unit = state.units[unitId];
  if (!unit || !isAlive(unit)) return [];
  const rule = state.rules.attackKinds[unit.attackKind];
  const enemies = aliveUnits(state, otherSide(unit.side));
  if (rule.reach === "any") return enemies.map((u) => u.id).sort();
  const front = enemies.filter((u) => u.row === "front");
  return (front.length > 0 ? front : enemies).map((u) => u.id).sort();
}

/**
 * Damage of one hit, before the random spread. Per creature alive: attack × multiplier × factor,
 * where the multiplier grows with attack above the target's defense and shrinks below it.
 */
export function baseDamage(attacker: UnitState, defender: UnitState, factor: number, rules: BattleRules): number {
  const d = rules.damage;
  const attack = effectiveStat(attacker, "attack", rules);
  const diff = attack - effectiveStat(defender, "defense", rules);
  const multiplier =
    diff >= 0
      ? Math.min(d.maxMultiplier, 1 + diff * d.bonusPerPointAbove)
      : Math.max(d.minMultiplier, 1 + diff * d.penaltyPerPointBelow);
  return aliveCount(attacker) * attack * multiplier * factor * elementFactor(attacker, defender, rules);
}

/** Elements and counters: strong against what it beats, weak against what beats it, neutral otherwise. */
export function elementFactor(attacker: UnitState, defender: UnitState, rules: BattleRules): number {
  const { beats, strong, weak } = rules.elements;
  if (beats[attacker.element]?.includes(defender.element)) return strong;
  if (beats[defender.element]?.includes(attacker.element)) return weak;
  return 1;
}

/**
 * Bonuses that hold for the whole battle, fixed at its start: faction synergy (2/3/4 stacks of one
 * faction on a side), the terrain of the battle's cell and the weather, both by element.
 */
function applyLastingBonuses(state: BattleState): void {
  const { synergies, terrain, weather } = state.rules;
  const units = Object.values(state.units).sort((a, b) => a.id.localeCompare(b.id));
  const add = (unit: UnitState, source: "synergy" | "terrain" | "weather", attack: number, defense: number) => {
    if (attack === 0 && defense === 0) return;
    unit.bonus.attack += attack;
    unit.bonus.defense += defense;
    push(state, { type: "bonus", unit: unit.id, source, attack, defense });
  };

  for (const side of sideIds) {
    const counts = new Map<string, number>();
    for (const unit of units) if (unit.side === side) counts.set(unit.faction, (counts.get(unit.faction) ?? 0) + 1);
    for (const unit of units) {
      if (unit.side !== side) continue;
      const stacks = counts.get(unit.faction) ?? 0;
      const reached = synergies.thresholds.filter((t) => stacks >= t.stacks).at(-1);
      if (reached) add(unit, "synergy", reached.attack, reached.defense);
    }
  }

  const terrainShares = state.context.terrain ? terrain[state.context.terrain] : undefined;
  const weatherShares = state.context.weather ? weather[state.context.weather] : undefined;
  for (const unit of units) {
    if (terrainShares && typeof terrainShares === "object") add(unit, "terrain", terrainShares[unit.element] ?? 0, 0);
    if (weatherShares && typeof weatherShares === "object") add(unit, "weather", weatherShares[unit.element] ?? 0, 0);
  }
}

/** Attack or defense with active modifier statuses (rage, armor) applied. */
export function effectiveStat(unit: UnitState, stat: "attack" | "defense", rules: BattleRules): number {
  let share = unit.bonus?.[stat] ?? 0;
  for (const status of unit.statuses) {
    const rule = rules.statuses[status.kind];
    if (rule.behavior === "modifier") share += rule[stat] ?? 0;
  }
  return unit.stats[stat] * Math.max(0.1, 1 + share);
}

/** Removes hit points from a stack and logs the damage (and the death). No shields, no spread. */
function loseHp(state: BattleState, target: UnitState, amount: number): void {
  const before = aliveCount(target);
  target.hpLeft = Math.max(0, target.hpLeft - amount);
  push(state, { type: "damage", unit: target.id, amount, killed: before - aliveCount(target), hpLeft: target.hpLeft });
  if (!isAlive(target)) {
    target.statuses = [];
    push(state, { type: "death", unit: target.id });
    firePassives(state, target, "on-death");
  }
}

/** A shield soaks up attack damage first; what it cannot hold goes through. */
function absorbByShield(state: BattleState, target: UnitState, amount: number): number {
  const shield = target.statuses.find((s) => s.kind === "shield");
  if (!shield || amount <= 0) return amount;
  const absorbed = Math.min(shield.power, amount);
  shield.power -= absorbed;
  push(state, { type: "shield_absorb", unit: target.id, amount: absorbed });
  if (shield.power <= 0) {
    target.statuses = target.statuses.filter((s) => s !== shield);
    push(state, { type: "status_end", unit: target.id, status: "shield" });
  }
  return amount - absorbed;
}

/**
 * Puts a status on a stack (mutating `state`). Re-applying refreshes it — the longer duration and the
 * stronger power win — instead of stacking. Durations are capped by the rules.
 */
export function addStatus(state: BattleState, unitId: string, status: Status): void {
  const unit = state.units[unitId];
  if (!unit || !isAlive(unit)) return;
  const rule = state.rules.statuses[status.kind];
  const turns = Math.min(rule.maxTurns, Math.max(1, Math.trunc(status.turns)));
  const power = Math.max(0, Math.round(status.power));
  const existing = unit.statuses.find((s) => s.kind === status.kind);
  if (existing) {
    existing.turns = Math.max(existing.turns, turns);
    existing.power = Math.max(existing.power, power);
  } else {
    unit.statuses.push({ kind: status.kind, turns, power });
  }
  const now = unit.statuses.find((s) => s.kind === status.kind) as Status;
  push(state, { type: "status", unit: unitId, status: status.kind, turns: now.turns, power: now.power });
}

/** Pure version of addStatus, for tests and tools: returns a new state. */
export function withStatus(state: BattleState, unitId: string, status: Status): BattleState {
  const next = structuredClone(state);
  addStatus(next, unitId, status);
  return next;
}

/**
 * Start of a stack's turn: damage over time, then every status loses a turn.
 * Returns false when the stack cannot act this turn (it died, or it is stunned).
 */
function startOfTurn(state: BattleState, unit: UnitState): boolean {
  for (const status of [...unit.statuses]) {
    if (state.rules.statuses[status.kind].behavior !== "dot" || !isAlive(unit)) continue;
    const amount = Math.max(1, status.power);
    push(state, { type: "status_tick", unit: unit.id, status: status.kind, amount });
    loseHp(state, unit, amount);
  }
  if (!isAlive(unit)) return false;

  for (const status of [...unit.statuses]) {
    if (state.rules.statuses[status.kind].behavior !== "turret") continue;
    const [victim] = pickRandom(state, aliveUnits(state, otherSide(unit.side)), 1);
    if (!victim) continue;
    push(state, { type: "status_tick", unit: unit.id, status: status.kind, amount: status.power });
    const through = absorbByShield(state, victim, Math.max(1, status.power));
    if (through > 0) loseHp(state, victim, through);
  }
  // The victim's last stand may have killed the turret's owner.
  if (!isAlive(unit)) return false;
  unit.energy += 1;

  const stunned = unit.statuses.some((s) => state.rules.statuses[s.kind].behavior === "stun");
  for (const status of unit.statuses) status.turns -= 1;
  for (const status of unit.statuses.filter((s) => s.turns <= 0)) {
    push(state, { type: "status_end", unit: unit.id, status: status.kind });
  }
  unit.statuses = unit.statuses.filter((s) => s.turns > 0);
  if (stunned) push(state, { type: "stunned", unit: unit.id });
  return !stunned;
}

function dealDamage(state: BattleState, attacker: UnitState, target: UnitState, factor: number): void {
  const rules = state.rules.damage;
  const rng = createRng(state.rng);
  const roll = 1 + (rng.next() * 2 - 1) * rules.spread;
  state.rng = rng.state();
  const amount = Math.max(rules.minimum, Math.round(baseDamage(attacker, target, factor, state.rules) * roll));
  const through = absorbByShield(state, target, amount);
  if (through > 0) loseHp(state, target, through);
  if (isAlive(target)) firePassives(state, target, "on-hit");
  for (const ally of aliveUnits(state, target.side)) {
    if (ally.id !== target.id) firePassives(state, ally, "ally-hit");
  }
}

function attack(state: BattleState, attacker: UnitState, target: UnitState): void {
  const rule = state.rules.attackKinds[attacker.attackKind];
  push(state, { type: "attack", unit: attacker.id, target: target.id, kind: attacker.attackKind });

  const rowFactor = target.row === "back" ? (rule.vsBack ?? 1) : (rule.vsFront ?? 1);
  // Whoever stands in the hit row or behind the target is decided before anyone takes damage.
  const victims =
    rule.area === "row"
      ? aliveUnits(state, target.side)
          .filter((u) => u.row === target.row)
          .sort((a, b) => a.slot - b.slot)
      : [target];
  const behind =
    rule.pierce !== undefined && target.row === "front"
      ? aliveUnits(state, target.side).find((u) => u.row === "back" && u.slot === target.slot)
      : undefined;

  // A stack killed meanwhile (by a chain of last stands set off by an earlier hit) is not hit again.
  for (const victim of victims) if (isAlive(victim)) dealDamage(state, attacker, victim, rule.factor * rowFactor);
  if (behind && rule.pierce !== undefined && isAlive(behind)) {
    dealDamage(state, attacker, behind, rule.factor * rule.pierce);
  }
}

/**
 * Applies one action for the unit whose turn it is and moves on to the next turn.
 * Returns a new state; throws InvalidActionError (and changes nothing) for anything the rules forbid.
 */
export function applyAction(state: BattleState, action: BattleAction): BattleState {
  const unit = currentUnit(state);
  if (!unit) throw new InvalidActionError("the battle is over");
  if (action.unit !== unit.id) throw new InvalidActionError(`it is ${unit.id}'s turn, not ${action.unit}'s`);

  const next = structuredClone(state);
  const actor = next.units[unit.id] as UnitState;
  if (action.type === "skip") {
    push(next, { type: "skip", unit: actor.id });
  } else if (action.type === "hero") {
    if (!canUseHero(next, actor.id)) throw new InvalidActionError(`${actor.side}'s hero ability is not available`);
    const hero = next.input.sides[actor.side].hero as HeroInput;
    const ability = next.abilities[hero.ability as string] as Ability;
    next.heroAbilityUsed = { ...(next.heroAbilityUsed ?? {}), [actor.side]: true };
    push(next, { type: "hero", side: actor.side, hero: hero.name, ability: ability.id });
    // The effect is aimed from the acting stack's place; it scales with the hero's level, not the stack.
    runEffect(next, actor, ability, { scale: hero.level, announce: false });
  } else if (action.type === "ability") {
    if (!usableAbilities(next, actor.id).includes(action.ability)) {
      throw new InvalidActionError(`${actor.id} cannot use ${action.ability} now`);
    }
    const ability = next.abilities[action.ability] as Ability;
    actor.energy -= ability.effect.energy ?? 0;
    runEffect(next, actor, ability);
  } else {
    if (!validTargets(next, actor.id).includes(action.target)) {
      throw new InvalidActionError(`${actor.id} cannot attack ${action.target} now`);
    }
    attack(next, actor, next.units[action.target] as UnitState);
  }
  next.moves.push(structuredClone(action));
  next.turn += 1;
  advanceTurn(next);
  return next;
}

/** Picks up to `count` distinct items with the battle's RNG (deterministic for a seed). */
function pickRandom<T extends { id: string }>(state: BattleState, items: T[], count: number): T[] {
  const pool = [...items].sort((a, b) => a.id.localeCompare(b.id));
  const rng = createRng(state.rng);
  const picked: T[] = [];
  while (picked.length < count && pool.length > 0) {
    picked.push(pool.splice(Math.floor(rng.next() * pool.length), 1)[0] as T);
  }
  state.rng = rng.state();
  return picked;
}

/** Whether the stack whose turn it is may spend it on its side's hero ability (once per battle). */
export function canUseHero(state: BattleState, unitId: string): boolean {
  const unit = state.units[unitId];
  if (!unit || !isAlive(unit) || currentUnit(state)?.id !== unitId) return false;
  const hero = state.input.sides[unit.side].hero;
  return Boolean(hero?.ability && state.abilities[hero.ability] && !state.heroAbilityUsed?.[unit.side]);
}

/** Active abilities this stack can use right now (enough energy). */
export function usableAbilities(state: BattleState, unitId: string): string[] {
  const unit = state.units[unitId];
  if (!unit || !isAlive(unit)) return [];
  return unit.abilities.filter((id) => {
    const ability = state.abilities[id];
    return ability?.kind === "active" && unit.energy >= (ability.effect.energy ?? Number.POSITIVE_INFINITY);
  });
}

function firePassives(state: BattleState, unit: UnitState, trigger: Ability["trigger"]): void {
  for (const id of unit.abilities) {
    const ability = state.abilities[id];
    if (ability?.kind === "passive" && ability.trigger === trigger) runEffect(state, unit, ability);
  }
}

function effectTargets(state: BattleState, owner: UnitState, ability: Ability): UnitState[] {
  const allies = aliveUnits(state, owner.side);
  const enemies = aliveUnits(state, otherSide(owner.side));
  switch (ability.effect.target) {
    case "self":
      return isAlive(owner) ? [owner] : [];
    case "neighbors":
      return allies.filter((u) => u.row === owner.row && Math.abs(u.slot - owner.slot) === 1);
    case "allies":
      return allies;
    case "ally-most-wounded": {
      const missing = (u: UnitState) => u.count * u.stats.hp - u.hpLeft;
      const wounded = allies
        .filter((u) => missing(u) > 0)
        .sort((a, b) => missing(b) - missing(a) || a.id.localeCompare(b.id));
      return wounded.slice(0, 1);
    }
    case "enemies":
      return enemies;
    case "enemies-front-row": {
      const front = enemies.filter((u) => u.row === "front");
      return front.length > 0 ? front : enemies;
    }
    case "enemy-random":
      return pickRandom(state, enemies, 1);
  }
}

/**
 * Executes an ability's effect as described by its data. `options.scale` replaces the owner's
 * creature count for per-creature effects (the hero's level for hero abilities).
 */
function runEffect(
  state: BattleState,
  owner: UnitState,
  ability: Ability,
  options: { scale?: number; announce?: boolean } = {},
): void {
  const effect = ability.effect;
  const scale =
    effect.scale === "flat" ? 1 : (options.scale ?? (effect.scale === "perCreature" ? aliveCount(owner) : owner.count));
  const amount = Math.round(effect.power * scale);
  const targets = effectTargets(state, owner, ability);
  if (options.announce !== false) push(state, { type: "ability", unit: owner.id, ability: ability.id });
  for (const target of targets) {
    if (!isAlive(target)) continue;
    if (effect.action === "status" && effect.status && effect.turns) {
      addStatus(state, target.id, { kind: effect.status, turns: effect.turns, power: amount });
    } else if (effect.action === "damage") {
      const through = absorbByShield(state, target, Math.max(1, amount));
      if (through > 0) loseHp(state, target, through);
    } else if (effect.action === "heal") {
      const healed = Math.min(target.count * target.stats.hp - target.hpLeft, amount);
      if (healed <= 0) continue;
      target.hpLeft += healed;
      push(state, { type: "heal", unit: target.id, amount: healed, hpLeft: target.hpLeft });
    }
  }
}
