import type {
  AttackKind,
  BattleEvent,
  BattleInput,
  BattleState,
  Row,
  SideId,
  StatusKind,
  UnitInput,
} from "@atlas/battle";

/**
 * What the battle screen draws, rebuilt from the battle log one event at a time. The scene never
 * computes game rules: it starts from the line-up, applies the engine's events in order (damage and
 * heal events carry the new HP) and, once the queue is empty, snaps to the engine's real state.
 */
export interface UnitView {
  id: string;
  side: SideId;
  row: Row;
  slot: number;
  name: string;
  creatureId: string;
  temporary: boolean;
  hpPerCreature: number;
  hpMax: number;
  hpLeft: number;
  /** Creatures alive in the stack. */
  count: number;
  statuses: StatusKind[];
}

export interface BattleView {
  sideNames: Record<SideId, string>;
  /** The hero leading each side, by name (none for a side without a hero). */
  heroes: Partial<Record<SideId, string>>;
  round: number;
  units: Record<string, UnitView>;
  winner: SideId | "draw" | null;
}

/** One thing to animate. `null` cue means the event changes nothing worth showing. */
export type Cue =
  | { kind: "round"; round: number }
  | { kind: "attack"; unit: string; target: string; attack: AttackKind }
  | { kind: "damage"; unit: string; amount: number; killed: number }
  | { kind: "heal"; unit: string; amount: number }
  | { kind: "death"; unit: string }
  | { kind: "status"; unit: string; status: StatusKind; on: boolean }
  | { kind: "tick"; unit: string; status: StatusKind; amount: number }
  | { kind: "absorb"; unit: string; amount: number }
  | { kind: "pass"; unit: string; reason: "skip" | "stunned" }
  | { kind: "ability"; unit: string; ability: string }
  | { kind: "bonus"; unit: string; attack: number; defense: number }
  | { kind: "hero"; side: SideId; hero: string; ability: string }
  | { kind: "end"; winner: SideId | "draw" };

const countOf = (hpLeft: number, hpPerCreature: number) => (hpLeft <= 0 ? 0 : Math.ceil(hpLeft / hpPerCreature));

function unitView(unit: UnitInput, side: SideId): UnitView {
  return {
    id: unit.id,
    side,
    row: unit.row,
    slot: unit.slot,
    name: unit.name,
    creatureId: unit.creatureId,
    temporary: unit.temporary,
    hpPerCreature: unit.stats.hp,
    hpMax: unit.count * unit.stats.hp,
    hpLeft: unit.count * unit.stats.hp,
    count: unit.count,
    statuses: [],
  };
}

/** The battlefield before anything happened: full stacks, no statuses. */
export function viewFromInput(input: BattleInput): BattleView {
  const units: Record<string, UnitView> = {};
  for (const side of ["a", "b"] as const) {
    for (const unit of input.sides[side].units) units[unit.id] = unitView(unit, side);
  }
  const heroes: Partial<Record<SideId, string>> = {};
  for (const side of ["a", "b"] as const) {
    const hero = input.sides[side].hero;
    if (hero) heroes[side] = hero.name;
  }
  return {
    sideNames: { a: input.sides.a.name, b: input.sides.b.name },
    heroes,
    round: 0,
    units,
    winner: null,
  };
}

/** The battlefield exactly as the engine has it (used to settle the view when animations finish). */
export function viewFromState(state: BattleState): BattleView {
  const view = viewFromInput(state.input);
  view.round = state.round;
  view.winner = state.result?.winner ?? null;
  for (const unit of Object.values(state.units)) {
    const shown = view.units[unit.id];
    if (!shown) continue;
    shown.hpLeft = unit.hpLeft;
    shown.count = countOf(unit.hpLeft, unit.stats.hp);
    shown.statuses = unit.statuses.map((s) => s.kind);
  }
  return view;
}

/** Applies one engine event to the view and says what to animate. Does not change the given view. */
export function applyEvent(view: BattleView, event: BattleEvent): { view: BattleView; cue: Cue | null } {
  const next = structuredClone(view);
  const unit = "unit" in event ? next.units[event.unit] : undefined;
  switch (event.type) {
    case "battle_start":
      return { view: next, cue: null };
    case "round_start":
      next.round = event.round;
      return { view: next, cue: { kind: "round", round: event.round } };
    case "skip":
      return { view: next, cue: { kind: "pass", unit: event.unit, reason: "skip" } };
    case "stunned":
      return { view: next, cue: { kind: "pass", unit: event.unit, reason: "stunned" } };
    case "attack":
      return { view: next, cue: { kind: "attack", unit: event.unit, target: event.target, attack: event.kind } };
    case "damage":
      if (unit) {
        unit.hpLeft = event.hpLeft;
        unit.count = countOf(event.hpLeft, unit.hpPerCreature);
      }
      return { view: next, cue: { kind: "damage", unit: event.unit, amount: event.amount, killed: event.killed } };
    case "heal":
      if (unit) {
        unit.hpLeft = event.hpLeft;
        unit.count = countOf(event.hpLeft, unit.hpPerCreature);
      }
      return { view: next, cue: { kind: "heal", unit: event.unit, amount: event.amount } };
    case "death":
      if (unit) {
        unit.hpLeft = 0;
        unit.count = 0;
        unit.statuses = [];
      }
      return { view: next, cue: { kind: "death", unit: event.unit } };
    case "status":
      if (unit && !unit.statuses.includes(event.status)) unit.statuses.push(event.status);
      return { view: next, cue: { kind: "status", unit: event.unit, status: event.status, on: true } };
    case "status_end":
      if (unit) unit.statuses = unit.statuses.filter((s) => s !== event.status);
      return { view: next, cue: { kind: "status", unit: event.unit, status: event.status, on: false } };
    case "status_tick":
      return { view: next, cue: { kind: "tick", unit: event.unit, status: event.status, amount: event.amount } };
    case "shield_absorb":
      return { view: next, cue: { kind: "absorb", unit: event.unit, amount: event.amount } };
    case "ability":
      return { view: next, cue: { kind: "ability", unit: event.unit, ability: event.ability } };
    case "bonus":
      return {
        view: next,
        cue: { kind: "bonus", unit: event.unit, attack: event.attack, defense: event.defense },
      };
    case "hero":
      return { view: next, cue: { kind: "hero", side: event.side, hero: event.hero, ability: event.ability } };
    case "battle_end":
      next.winner = event.winner;
      return { view: next, cue: { kind: "end", winner: event.winner } };
  }
}

/** How long a cue plays at normal speed, in ms. The scene waits this long before the next event. */
export function cueDuration(cue: Cue): number {
  switch (cue.kind) {
    case "round":
      return 600;
    case "attack":
      return 450;
    case "damage":
    case "heal":
    case "death":
      return 400;
    case "ability":
      return 600;
    case "hero":
      return 900;
    case "end":
      return 1000;
    case "bonus":
      return 150;
    default:
      return 300;
  }
}

/** Screen size of the battle canvas. */
export const screenSize = { width: 960, height: 540 } as const;

/**
 * Where a stack stands. Side a on the left, side b on the right; front rows face each other in the
 * middle, back rows behind them; slots go top to bottom.
 */
export function slotPosition(side: SideId, row: Row, slot: number): { x: number; y: number } {
  const columns = { a: { back: 110, front: 290 }, b: { front: 670, back: 850 } } as const;
  return { x: columns[side][row], y: 150 + slot * 140 };
}
