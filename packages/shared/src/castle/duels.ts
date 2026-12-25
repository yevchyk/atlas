import { z } from "zod";
import { battleFormatIds } from "../content/field";
import { idSchema, resourceIdSchema } from "../content/schemas";

/** content/battle/duel.json: a friendly battle with a copy of a neighbour's army. */
export const duelRulesSchema = z
  .object({
    note: z.string().optional(),
    format: z.enum(battleFormatIds),
    /** Strength of the hosts, percent of that of the guest. */
    even: z.number().int().min(20).max(300),
    /** How far from the edge of the field both sides line up, centimetres. */
    edge: z.number().int().min(4000).max(12_000),
    /** Metres: a guest this close to the castle sees it on the map and fights on the streets around it. */
    near: z.number().int().min(0),
    /** The ready field for everybody else: a link to a yard does not tell where the castle stands. */
    field: idSchema,
    /** For a victory of the guest, as for a practice battle: the first few of a day. */
    win: z.record(resourceIdSchema, z.number().int().min(0)),
    xp: z.number().int().min(0),
  })
  .strict();
export type DuelRules = z.infer<typeof duelRulesSchema>;

/** How often each of two players has won against the other, as one of them counts it. */
export interface DuelScore {
  own: number;
  foe: number;
}
