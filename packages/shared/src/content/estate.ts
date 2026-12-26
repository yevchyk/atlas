import { z } from "zod";
import { idSchema } from "./schemas";

const percent = z.number().int().min(0).max(100);

/** content/battle/estate.json: how many houses of fighters stand in a castle, and where their blueprints come from. */
export const estateRulesSchema = z
  .object({
    note: z.string().optional(),
    /** The building of the castle that gives the places. */
    building: idSchema,
    /** Places by its level. */
    places: z.array(z.number().int().min(1).max(40)).min(1),
    /** Full squads of one kind that make a blueprint of their house. */
    squads: z.number().int().min(1).max(10),
    golden: z.object({ boss: percent, beast: percent }).strict(),
  })
  .strict()
  .refine((r) => r.places.every((n, i) => i === 0 || n >= (r.places[i - 1] ?? 0)), {
    message: "a higher level never takes places away",
  });
export type EstateRules = z.infer<typeof estateRulesSchema>;
