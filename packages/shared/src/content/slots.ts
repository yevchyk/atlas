import { z } from "zod";
import { idSchema } from "./schemas";

/** A battle takes so many squads of one side: more places than that would be a promise nobody keeps. */
const places = z.number().int().min(2).max(12);

/** content/battle/slots.json: how many squads a hero leads and a castle holds. */
export const slotRulesSchema = z
  .object({
    note: z.string().optional(),
    /** The building of the castle that gives the places, by its id. */
    building: idSchema,
    /** Whether one place takes at most a full squad, or as many fighters of its kind as come. */
    oneSquad: z.boolean(),
    /** At level 1, 2, 3…; the last one holds for all higher levels. */
    levels: z.array(z.object({ hero: places, castle: places }).strict()).min(1),
  })
  .strict()
  .refine(
    (r) =>
      r.levels.every((l, i) => {
        const before = r.levels[i - 1];
        return !before || (l.hero >= before.hero && l.castle >= before.castle);
      }),
    "a higher level never takes places away",
  );
export type SlotRules = z.infer<typeof slotRulesSchema>;
