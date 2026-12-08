import { z } from "zod";

export const battleRulesSchema = z.object({
  note: z.string().optional(),
  /** Places in each row; a side has a front and a back row. */
  slotsPerRow: z.number().int().min(1).max(6),
  /** After this many rounds without a winner the battle is a draw. */
  maxRounds: z.number().int().min(1).max(200),
});
export type BattleRules = z.infer<typeof battleRulesSchema>;

/** Used when a caller passes no rules (tests, Lab). Mirrors content/battle/rules.json. */
export const defaultBattleRules: BattleRules = { slotsPerRow: 3, maxRounds: 30 };
