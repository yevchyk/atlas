import { z } from "zod";
import { resourceIdSchema } from "../content/schemas";

/** content/player.json */
export const playerRulesSchema = z
  .object({
    note: z.string().optional(),
    /** The first one is level 1. */
    levels: z
      .array(
        z
          .object({
            /** Experience needed for this level, counted from the very beginning. */
            xp: z.number().int().min(0),
            /** Outposts on top of `maxPerPlayer` in world/outposts.json. */
            extraOutposts: z.number().int().min(0).max(50),
            /** What the level brings on the day it comes. */
            gift: z.record(resourceIdSchema, z.number().int().positive()).default({}),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()
  .refine((r) => r.levels[0]?.xp === 0, { message: "level 1 needs no experience" })
  .refine((r) => r.levels.every((l, i) => i === 0 || l.xp > (r.levels[i - 1]?.xp ?? 0)), {
    message: "every level needs more experience than the one before",
  });
export type PlayerRules = z.infer<typeof playerRulesSchema>;

export function playerLevelFromXp(xp: number, rules: PlayerRules): number {
  return Math.max(1, rules.levels.filter((l) => l.xp <= xp).length);
}

export function extraOutposts(level: number, rules: PlayerRules): number {
  return rules.levels[Math.min(level, rules.levels.length) - 1]?.extraOutposts ?? 0;
}

/** How far the player is, as they see it. */
export interface PlayerProgress {
  level: number;
  xp: number;
  /** Experience at which this level began and at which the next one comes; null at the last level. */
  from: number;
  next: number | null;
}

export function playerProgress(xp: number, rules: PlayerRules): PlayerProgress {
  const level = playerLevelFromXp(xp, rules);
  return { level, xp, from: rules.levels[level - 1]?.xp ?? 0, next: rules.levels[level]?.xp ?? null };
}
