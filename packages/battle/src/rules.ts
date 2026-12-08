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
};
