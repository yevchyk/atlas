import { z } from "zod";
import { playerNationSchema } from "../content/models";

const lines = z.array(z.string().min(3).max(70)).min(1);

/** content/town/says.json: what the people of a town answer when somebody touches them. */
export const folkWordsSchema = z
  .object({
    note: z.string().optional(),
    people: z
      .record(
        z.string(),
        z
          .object({
            name: z.string().min(2).max(20),
            /** Without words of their own they speak as any fighter. */
            says: lines.optional(),
            /** Only after dark. */
            night: lines.optional(),
          })
          .strict(),
      )
      .refine((of) => of.fighter?.says, "Somebody has to speak for the fighters."),
    /** What townspeople of a nation say besides. */
    home: z.record(playerNationSchema, lines),
    /** What becomes of the old fence when the first real wall stands. */
    walls: z.record(playerNationSchema, z.string().min(3).max(60)),
    /** The few of all these lines that are worth a postcard. */
    cards: lines,
  })
  .strict()
  .refine((of) => {
    const said = new Set(Object.values(of.people).flatMap((p) => [...(p.says ?? []), ...(p.night ?? [])]));
    return of.cards.every((line) => said.has(line));
  }, "A postcard has the words of somebody of the town.");
export type FolkWords = z.infer<typeof folkWordsSchema>;
