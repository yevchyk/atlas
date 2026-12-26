import { z } from "zod";
import { idSchema, resourceIdSchema } from "../content/schemas";
import type { PlayerProgress } from "./levels";

/** What the server can see by itself in the player's records. */
export const stepChecks = ["nation", "lair", "outpost", "castle", "dwelling", "chest", "wild", "fort", "hero"] as const;
export type StepCheck = (typeof stepChecks)[number];
/** The screen where the step is done. */
export const stepPlaces = ["map", "army", "buildings", "castle", "fort"] as const;
export type StepPlace = (typeof stepPlaces)[number];

/** content/steps.json: what a new player does first. */
export const firstStepsSchema = z
  .object({
    note: z.string().optional(),
    steps: z
      .array(
        z
          .object({
            id: idSchema,
            check: z.enum(stepChecks),
            name: z.string().min(1),
            /** The same as news, when it is done: "Замок стоїть". */
            told: z.string().min(1),
            about: z.string().min(1),
            go: z.enum(stepPlaces),
            reward: z
              .record(resourceIdSchema, z.number().int().positive())
              .refine((r) => Object.keys(r).length > 0, { message: "a step without a reward" }),
            xp: z.number().int().min(0),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()
  .refine((s) => new Set(s.steps.map((x) => x.id)).size === s.steps.length, { message: "step ids must be unique" });
export type FirstStep = z.infer<typeof firstStepsSchema>["steps"][number];

export interface StepView extends Omit<FirstStep, "check"> {
  done: boolean;
  /** The reward is taken. */
  claimed: boolean;
}

/** GET /steps */
export interface StepsView {
  steps: StepView[];
  progress: PlayerProgress;
}
