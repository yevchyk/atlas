import { z } from "zod";
import { type SkillEffect, skillEffects, type Troop, type TroopTraitId, troopTraitIds } from "./field";

const percent = z.number().min(0).max(1000);
const points = z.number().int().min(1);
const levels = z.array(points).min(1).max(5);

/**
 * content/battle/points.json: what everything about a fighter costs. The numbers come from battles that the game
 * plays against itself (`pnpm balance fight`); how they were found is told in docs/troop-points.md.
 */
export const pointRulesSchema = z
  .object({
    note: z.string().optional(),
    /** What a full squad costs, whoever is in it: seven riflemen and sixty wolves alike. */
    full: points,
    /** What somebody who goes alone costs: more than a squad, much less than an army. */
    lone: points,
    /** How far from its price a squad may be, percent. */
    spread: percent,
    /** The measure: a squad of nobody special, its life, its blow in one tick and its defence. */
    plain: z.object({ points, life: points, blow: points, defense: points, pace: points }).strict(),
    /** Life and blow multiply, so each makes the other dearer. Percent of the power: 50 is a square root. */
    together: percent.max(100),
    /** A point of defence, percent of the whole price. */
    defense: percent,
    /** Percent of the power for the pace: walking twice as fast costs little, but it costs. */
    pace: percent.max(100),
    attacks: z.record(z.enum(["melee", "ranged", "magic-area", "piercing", "assassin"]), percent) as z.ZodType<
      Record<Troop["attack"], number>
    >,
    /** The whole price with a trait, percent of the price without it. */
    traits: z.record(z.enum(troopTraitIds), percent) as z.ZodType<Record<TroopTraitId, number>>,
    /** A trait against somebody costs so much more on whoever shoots: they choose whom to hit. */
    aimed: percent,
    /** Guns: percent of the whole price for the range, for a shot over the roofs and for the ability to break walls. */
    guns: z.object({ base: percent, area: percent, high: percent, walls: percent }).strict(),
    /** What a skill adds, percent of what the same thing would cost if it never stopped. */
    skills: z
      .object({
        effects: z.record(z.enum(skillEffects), percent) as z.ZodType<Record<SkillEffect, number>>,
        /** How many squads usually feel it when it is for all friends or all enemies around. */
        friends: percent,
        foes: percent,
        /** Percent mended, or points of heart taken, against a blow of a percent: these are worth many times more. */
        mend: z.number().min(0),
        fright: z.number().min(0),
      })
      .strict(),
    /** What one building of fighters gives in a week, by its level, all its fighters together. */
    week: levels,
    /** What joins a player who has met fighters on the map, at least and at most. */
    find: z.tuple([points, points]),
  })
  .strict();
export type PointRules = z.infer<typeof pointRulesSchema>;
