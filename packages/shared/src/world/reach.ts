import { z } from "zod";

/** content/world/reach.json: how far the hand of a player goes. */
export const reachSchema = z
  .object({
    note: z.string().optional(),
    /** The circle on the map: whatever lies in it can be taken. */
    metres: z.number().int().min(50).max(500),
    /** The server knows only the cell of a player: it lets in everything so many cells away. */
    cellSteps: z.number().int().min(1).max(3),
  })
  .strict();
export type Reach = z.infer<typeof reachSchema>;
