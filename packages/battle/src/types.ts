import type { Ability, Creature } from "@atlas/shared";
import type { BattleRules, StatusKind } from "./rules";

export type SideId = "a" | "b";
export type Row = "front" | "back";
export type AttackKind = Creature["attack"];

export const sideIds: readonly SideId[] = ["a", "b"];
export const rows: readonly Row[] = ["front", "back"];

export function otherSide(side: SideId): SideId {
  return side === "a" ? "b" : "a";
}

/** One stack of identical creatures on the battlefield, as given to createBattle. */
export interface UnitInput {
  /** Unique within the battle, e.g. the card id. */
  id: string;
  creatureId: string;
  name: string;
  /** How many creatures in the stack (squad size). */
  count: number;
  /** Per creature. */
  stats: { hp: number; attack: number; defense: number; speed: number };
  attackKind: AttackKind;
  element: Creature["element"];
  faction: string;
  role: Creature["role"];
  abilities: string[];
  /** Temporary creatures die for good; strategies may protect them. */
  temporary: boolean;
  row: Row;
  /** 0-based position in the row. */
  slot: number;
}

/**
 * The hero who leads a side from behind the lines (issue H3). It is not a stack: it cannot be attacked.
 * Its skills give the whole side lasting attack/defense shares, and its ability can be used once per
 * battle as one of the side's moves.
 */
export interface HeroInput {
  /** The hero's card id. */
  id: string;
  name: string;
  creatureId: string;
  level: number;
  /** Shares added to every stack of the side for the whole battle (from the hero's skills). */
  bonus: { attack: number; defense: number };
  /** The hero ability (an ability id); used once, whatever its trigger or energy. */
  ability?: string;
}

export interface SideInput {
  name: string;
  units: UnitInput[];
  hero?: HeroInput;
}

export interface BattleInput {
  sides: Record<SideId, SideInput>;
  /** Where and when the battle happens; used by modifiers in later steps. */
  context?: { terrain?: string; weather?: string };
}

/** A status on a stack. `turns` counts the stack's own turns left; `power` means damage per turn or shield size. */
export interface Status {
  kind: StatusKind;
  turns: number;
  power: number;
}

export interface UnitState extends UnitInput {
  side: SideId;
  /** Hit points left for the whole stack. The stack has ceil(hpLeft / stats.hp) creatures alive. */
  hpLeft: number;
  statuses: Status[];
  /** One point per own turn; active abilities spend it. */
  energy: number;
  /** Lasting attack/defense shares from faction synergy, terrain and weather, fixed at the battle's start. */
  bonus: { attack: number; defense: number };
}

export type BattleEvent =
  | { type: "battle_start"; seed: number }
  | { type: "round_start"; round: number; order: string[] }
  | { type: "skip"; unit: string }
  | { type: "attack"; unit: string; target: string; kind: AttackKind }
  | { type: "damage"; unit: string; amount: number; killed: number; hpLeft: number }
  | { type: "death"; unit: string }
  | { type: "status"; unit: string; status: StatusKind; turns: number; power: number }
  | { type: "status_tick"; unit: string; status: StatusKind; amount: number }
  | { type: "status_end"; unit: string; status: StatusKind }
  | { type: "shield_absorb"; unit: string; amount: number }
  | { type: "stunned"; unit: string }
  | { type: "ability"; unit: string; ability: string }
  | { type: "heal"; unit: string; amount: number; hpLeft: number }
  | { type: "bonus"; unit: string; source: "synergy" | "terrain" | "weather" | "hero"; attack: number; defense: number }
  /** A side's hero used its ability (its effects follow as status/damage/heal events). */
  | { type: "hero"; side: SideId; hero: string; ability: string }
  | { type: "battle_end"; winner: SideId | "draw"; reason: "eliminated" | "max_rounds" };

export interface BattleResult {
  winner: SideId | "draw";
  reason: "eliminated" | "max_rounds";
}

/** What a player (or a strategy) does on a unit's turn. */
export type BattleAction =
  | { type: "skip"; unit: string }
  | { type: "attack"; unit: string; target: string }
  | { type: "ability"; unit: string; ability: string }
  /** The unit spends its turn letting the side's hero use the hero ability (once per battle). */
  | { type: "hero"; unit: string };

/** Everything about a battle in progress. Plain JSON: save it between moves, resume anywhere. */
export interface BattleState {
  version: 1;
  seed: number;
  /** RNG position (see Rng.state); the next random number continues from here. */
  rng: number;
  round: number;
  maxRounds: number;
  /** Unit ids in the order they act this round. Dead units are skipped when their turn comes. */
  order: string[];
  /** Index into `order` of the unit whose turn it is. */
  turn: number;
  sideNames: Record<SideId, string>;
  units: Record<string, UnitState>;
  context: { terrain?: string; weather?: string };
  result: BattleResult | null;
  log: BattleEvent[];
  /** The rules this battle runs by, so a saved battle finishes by the rules it started with. */
  rules: BattleRules;
  /** Definitions of the abilities the stacks have, for the same reason. */
  abilities: Record<string, Ability>;
  /** The line-up the battle started from and every action since: enough to replay it exactly. */
  input: BattleInput;
  moves: BattleAction[];
  /** Sides whose hero has used its ability (once per battle). */
  heroAbilityUsed?: Partial<Record<SideId, boolean>>;
}
