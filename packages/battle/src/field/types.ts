import type { BattleFormatId, FieldRules, SkillEffect, SpellId, SquadBand, StructureKind, Troop } from "@atlas/shared";
import type { StrategyId } from "../strategies";
import type { Point } from "./math";

export type FieldSide = "attacker" | "defender";
export const fieldSides: readonly FieldSide[] = ["attacker", "defender"];
export const otherSide = (side: FieldSide): FieldSide => (side === "attacker" ? "defender" : "attacker");

/** What a squad does when nobody tells it anything. */
export type Stance = "attack" | "defend" | "hold-fire";

export type SquadOrder =
  | { kind: "none" }
  | { kind: "move"; path: Point[] }
  | { kind: "attack"; target: string }
  | { kind: "hold" }
  | { kind: "retreat"; path: Point[] };

/** One standing condition a squad carries: it reacts by itself while the phone is in a pocket. */
export type SquadCondition = { when: "enemy-near"; act: "attack" } | { when: "morale-low"; act: "retreat" };

export interface SquadEffect {
  kind: "regrowth" | "stone-skin" | "rally-call" | "burn" | SkillEffect;
  /** Last tick it works. */
  until: number;
  power: number;
}

export interface SquadHero {
  id: string;
  name: string;
  /** Recipe in content/models. */
  model: string;
  /** Mana brought to the start of the battle on top of the usual. */
  mana?: number;
  /** 1 when missing. A gift grows with it. */
  level?: number;
  /** What only this hero can do: an id in `rules.gifts`. */
  gift?: string;
  /** Spells this hero knows; all of them when missing. */
  spells?: SpellId[];
}

/** What a squad has done in this battle: afterwards it may earn a name or a trait (content/battle/veterans.json). */
export interface SquadDeeds {
  /** Ticks of fighting on a bridge, and of blows into a flank or the back. */
  bridge: number;
  flank: number;
  breaches: number;
  monsters: number;
  charges: number;
  shot: number;
  /** The least heart it has had while still in line, hundredths of a point. */
  lowest: number;
}

export interface Squad {
  id: string;
  side: FieldSide;
  troop: string;
  name: string;
  /** Hired for one battle: dies for good, so careful players keep it behind. */
  temporary: boolean;
  hero: SquadHero | null;
  x: number;
  y: number;
  dir: number;
  /** Hundredths of a hit point of the whole squad. */
  hp: number;
  maxHp: number;
  /** Hundredths of a point, 0..full×100. */
  morale: number;
  status: "line" | "fleeing" | "gone" | "dead";
  stance: Stance;
  order: SquadOrder;
  /** Where it returns to when it defends. */
  post: Point;
  condition: SquadCondition | null;
  effects: SquadEffect[];
  /** Whom it fights hand to hand, whom it shoots at, which wall it breaks. */
  fighting: string | null;
  /** Whom it is after. */
  chasing: string | null;
  shooting: string | null;
  breaking: string | null;
  /** Centimetres run since the last fight: a charge needs a run-up. */
  runUp: number;
  /** Whether it moved in the last tick (moving archers do not shoot). */
  moving: boolean;
  /** Its way over the field, and the tick and goal it was found for. */
  way: Point[];
  wayTo: Point | null;
  wayTick: number;
  kills: number;
  /** Tick it broke and ran. */
  fledAt: number;
  /**
   * What an order to strike lights in a squad: so many strong blows are still in it; once they are spent, the next
   * order lights it anew from the tick `again` on. Missing until the first such order.
   */
  zeal?: { blows: number; again: number };
  /** The tick from which its own skill can be used again; missing until the first time. */
  skillAt?: number;
  /** Guns: the tick of the last shot, and the wall or tower they shoot at. */
  shotAt?: number;
  shelling?: string | null;
  /** A squad with a name of its own and what it has learned. */
  band?: SquadBand;
  /** Missing in battles that began before deeds were written down. */
  deeds?: SquadDeeds;
}

export interface FieldStructure {
  id: string;
  side: FieldSide;
  kind: StructureKind;
  /** Ends of a wall, gate or moat; both the same for towers and traps. */
  a: Point;
  b: Point;
  hp: number;
  maxHp: number;
  /** A trap that has gone off, a tower that aims at someone. */
  spent: boolean;
  target: string | null;
  /**
   * What it has done so far, for the story after the battle. Towers, cannons and traps: hundredths of fighters
   * felled. Walls and gates: ticks somebody spent on breaking them. A moat: ticks enemies spent in it, squad by squad.
   */
  work?: number;
}

export interface FieldZone {
  kind: "fire-rain" | "thorn-wall" | "fog";
  side: FieldSide;
  at: Point;
  /** Ends of a strip. */
  to: Point | null;
  size: number;
  until: number;
  power: number;
}

export type FieldOrder =
  | { type: "move"; squads: string[]; path: Point[]; condition?: SquadCondition }
  | { type: "attack"; squads: string[]; target: string; condition?: SquadCondition }
  | { type: "hold"; squads: string[]; condition?: SquadCondition }
  | { type: "stance"; squads: string[]; stance: Stance; condition?: SquadCondition }
  | { type: "disengage"; squads: string[]; path: Point[] }
  | { type: "rally"; squads: string[] }
  /** Its own skill. At `target`, or at whoever it is busy with. */
  | { type: "skill"; squads: string[]; target?: string }
  | { type: "cast"; spell: SpellId; at?: Point; to?: Point; squad?: string };

export interface SideState {
  doctrine: StrategyId;
  /** Command points and their ceiling. */
  points: number;
  cap: number;
  mana: number;
  /** Squads it started with. */
  squads: number;
  spent: number;
}

export interface FieldBattle {
  id: string;
  map: string;
  format: BattleFormatId;
  tick: number;
  phase: "deploy" | "fight" | "over";
  winner: FieldSide | "draw" | null;
  squads: Squad[];
  structures: FieldStructure[];
  zones: FieldZone[];
  sides: Record<FieldSide, SideState>;
  /** Orders given since the last tick: they take effect at the start of the next one. */
  waiting: Array<{ side: FieldSide; order: FieldOrder }>;
  /** Position of the random generator. Never leaves the server while the battle goes on. */
  rng: number;
  siege: boolean;
}

/** A battle without its random generator: enough to check and show orders, too little to know the future. */
export type OpenBattle = Omit<FieldBattle, "rng">;

export type FieldEvent =
  | { type: "clash"; a: string; b: string; charge: boolean; braced: boolean; side: "front" | "flank" | "rear" }
  | {
      type: "hit";
      from: string;
      to: string;
      how: "melee" | "ranged" | "gun" | "magic" | "skill" | "tower" | "cannon" | "fire" | "trap";
      kills: number;
    }
  | { type: "shaken"; squad: string }
  | { type: "fled"; squad: string }
  | { type: "rallied"; squad: string }
  | { type: "gone"; squad: string }
  | { type: "dead"; squad: string }
  | { type: "breach"; structure: string }
  | { type: "cast"; side: FieldSide; spell: SpellId; at: Point | null; squad: string | null }
  | { type: "skill"; squad: string; skill: string; foe: string | null }
  /** A shot at a wall or a tower. */
  | { type: "shell"; from: string; structure: string }
  | { type: "condition"; squad: string; when: SquadCondition["when"] }
  | { type: "over"; winner: FieldSide | "draw" };

/** Everything the engine reads and never changes. */
export interface FieldContext {
  rules: FieldRules;
  troops: Record<string, Troop>;
}
