import { z } from "zod";
import { nationSchema } from "./models";
import { idSchema, resourceIdSchema, terrainSchema } from "./schemas";

/**
 * Where players get fighters of the big battles. Nobody assembles a fighter by hand (only an admin does, in the
 * forge): some are met on the map, the rest come little by little from buildings of the player's own nation.
 */

/** content/battle/dwellings.json */
export const troopDwellingSchema = z
  .object({
    id: idSchema,
    name: z.string().min(1),
    /** Whose it is. A wild one is nobody's: anybody can have it who has its blueprint. */
    nation: nationSchema,
    about: z.string().min(1),
    /** The building can be raised only by those who found its card. */
    needsCard: z.boolean().default(false),
    /** Price of every level. */
    cost: z
      .array(z.record(resourceIdSchema, z.number().int().min(0)))
      .min(1)
      .max(5),
    fighters: z
      .array(
        z
          .object({
            troop: idSchema,
            /** What part of the points of a level (`week` in points.json) goes to them, percent, by level. */
            share: z.array(z.number().int().min(0).max(100)).min(1).max(5),
            /** Fighters a week, by level. Follows from the share and the price: `pnpm balance write` counts it. */
            perWeek: z.array(z.number().int().min(0).max(1000)).min(1).max(5),
          })
          .strict(),
      )
      .min(1),
    /** Somebody who goes alone: they come once the house has reached the level, to whoever has none like them. */
    master: z
      .object({ troop: idSchema, from: z.number().int().min(1).max(5) })
      .strict()
      .optional(),
    /** How many days of recruits wait inside before new ones stop coming. */
    holdsDays: z.number().int().min(1).max(30),
  })
  .strict()
  .refine((d) => new Set(d.fighters.flatMap((f) => [f.perWeek.length, f.share.length])).size === 1, {
    message: "every fighter of a building needs a number for each of its levels",
  })
  .refine((d) => d.fighters.every((f) => f.perWeek.length === d.cost.length), {
    message: "every level of a building needs a price",
  })
  .refine((d) => d.nation !== "wild" || d.needsCard, { message: "a wild house is found, not given" })
  .refine((d) => !d.master || d.master.from <= d.cost.length, { message: "the master comes at a level there is" });
export type TroopDwelling = z.infer<typeof troopDwellingSchema>;
export const troopDwellingListSchema = z.array(troopDwellingSchema).min(1);

/** content/battle/wilds.json: who is met on the map, by terrain. */
export const troopWildsSchema = z
  .object({
    note: z.string().optional(),
    byTerrain: z.record(
      terrainSchema,
      z
        .array(
          z
            .object({
              troop: idSchema,
              /** How often, against the others of the same terrain. */
              weight: z.number().int().min(1).max(100),
              /** Fighters who join the player there, at least and at most. */
              joins: z.tuple([z.number().int().min(1), z.number().int().min(1)]),
            })
            .strict()
            .refine((w) => w.joins[0] <= w.joins[1], { message: "the least comes first" }),
        )
        .min(1),
    ),
  })
  .strict();
export type TroopWilds = z.infer<typeof troopWildsSchema>;
