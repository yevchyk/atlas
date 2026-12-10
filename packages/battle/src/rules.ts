import { z } from "zod";

const attackKindRuleSchema = z.object({
  /** "front": only the enemy front row while anyone there is alive; "any": any living enemy. */
  reach: z.enum(["front", "any"]),
  factor: z.number().positive(),
  /** Hits every living stack in the target's row. */
  area: z.literal("row").optional(),
  /** Also hits the stack right behind the target (same slot, back row) for this share. */
  pierce: z.number().positive().optional(),
  /** Multipliers by the target's row. */
  vsBack: z.number().positive().optional(),
  vsFront: z.number().positive().optional(),
});
export type AttackKindRule = z.infer<typeof attackKindRuleSchema>;

const statusRuleSchema = z.discriminatedUnion("behavior", [
  /** Damage over time: `power` hit points each turn (shields do not stop it). */
  z.object({ behavior: z.literal("dot"), maxTurns: z.number().int().min(1) }),
  /** The stack loses its turns. */
  z.object({ behavior: z.literal("stun"), maxTurns: z.number().int().min(1) }),
  /** Absorbs up to `power` damage from attacks, then breaks. */
  z.object({ behavior: z.literal("shield"), maxTurns: z.number().int().min(1) }),
  /** At the start of its owner's turn, hits a random enemy for `power` (shields absorb it). */
  z.object({ behavior: z.literal("turret"), maxTurns: z.number().int().min(1) }),
  /** Changes attack and defense by these shares while active. */
  z.object({
    behavior: z.literal("modifier"),
    attack: z.number().min(-0.9).max(5).optional(),
    defense: z.number().min(-0.9).max(5).optional(),
    maxTurns: z.number().int().min(1),
  }),
]);
export type StatusRule = z.infer<typeof statusRuleSchema>;

export { type StatusKindId as StatusKind, statusKindIds as statusKinds } from "@atlas/shared";

export const battleRulesSchema = z.object({
  note: z.string().optional(),
  /** Places in each row; a side has a front and a back row. */
  slotsPerRow: z.number().int().min(1).max(6),
  /** After this many rounds without a winner the battle is a draw. */
  maxRounds: z.number().int().min(1).max(200),
  damage: z.object({
    note: z.string().optional(),
    /** Random ± share on every hit. */
    spread: z.number().min(0).max(0.5),
    minimum: z.number().int().min(0),
    /** Each point of attack above the target's defense adds this share... */
    bonusPerPointAbove: z.number().min(0),
    maxMultiplier: z.number().min(1),
    /** ...and each point below takes this share away. */
    penaltyPerPointBelow: z.number().min(0),
    minMultiplier: z.number().positive().max(1),
  }),
  attackKinds: z.object({
    melee: attackKindRuleSchema,
    ranged: attackKindRuleSchema,
    "magic-area": attackKindRuleSchema,
    piercing: attackKindRuleSchema,
    assassin: attackKindRuleSchema,
  }),
  statuses: z.object({
    note: z.string().optional(),
    poison: statusRuleSchema,
    burn: statusRuleSchema,
    stun: statusRuleSchema,
    shield: statusRuleSchema,
    rage: statusRuleSchema,
    armor: statusRuleSchema,
    turret: statusRuleSchema,
    inspire: statusRuleSchema,
  }),
});
export type BattleRules = z.infer<typeof battleRulesSchema>;

/** Used when a caller passes no rules (tests, Lab). Mirrors content/battle/rules.json. */
export const defaultBattleRules: BattleRules = {
  slotsPerRow: 3,
  maxRounds: 30,
  damage: {
    spread: 0.1,
    minimum: 1,
    bonusPerPointAbove: 0.05,
    maxMultiplier: 3,
    penaltyPerPointBelow: 0.025,
    minMultiplier: 0.3,
  },
  attackKinds: {
    melee: { reach: "front", factor: 1 },
    ranged: { reach: "any", factor: 1 },
    "magic-area": { reach: "any", factor: 0.6, area: "row" },
    piercing: { reach: "front", factor: 1, pierce: 0.5 },
    assassin: { reach: "any", factor: 1, vsBack: 1.25, vsFront: 0.75 },
  },
  statuses: {
    poison: { behavior: "dot", maxTurns: 5 },
    burn: { behavior: "dot", maxTurns: 3 },
    stun: { behavior: "stun", maxTurns: 2 },
    shield: { behavior: "shield", maxTurns: 3 },
    rage: { behavior: "modifier", attack: 0.3, defense: -0.3, maxTurns: 3 },
    armor: { behavior: "modifier", defense: 0.5, maxTurns: 2 },
    turret: { behavior: "turret", maxTurns: 5 },
    inspire: { behavior: "modifier", attack: 0.15, maxTurns: 30 },
  },
};
