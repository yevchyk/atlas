import { z } from "zod";

/** content/world/memory.json: how long the server remembers where a player has been. */
export const memorySchema = z
  .object({
    note: z.string().optional(),
    /** So many days a finished battle can be looked at again on its own streets. */
    placeDays: z.number().int().min(1).max(60),
  })
  .strict();
export type Memory = z.infer<typeof memorySchema>;
