import { z } from "zod";

/** POST /reports: a player tells about a problem. Never add a location here. */
export const problemReportSchema = z
  .object({
    text: z.string().trim().min(3).max(2000),
    /** The address of the screen inside the game, such as `#/castle`. */
    screen: z.string().max(200),
    /** Browser and size of the screen. */
    device: z.string().max(400),
  })
  .strict();
export type ProblemReport = z.infer<typeof problemReportSchema>;

export interface ProblemReportView extends ProblemReport {
  id: number;
  player: string;
  at: string;
  done: boolean;
}
