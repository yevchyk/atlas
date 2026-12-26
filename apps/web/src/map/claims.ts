import type { StepsView, StepView } from "@atlas/shared";
import { api } from "../api";

/** A step whose reward has just been taken, and how far the player has come with it. */
export interface Claimed {
  step: StepView;
  /** "3 з 7" */
  way: string;
}

/** Takes the rewards of all first steps that are done, for pages far from the map. */
export async function claimDone(): Promise<Claimed[]> {
  const { steps } = await api<StepsView>("/steps");
  const took = steps.filter((s) => s.claimed).length;
  const got: Claimed[] = [];
  for (const step of steps.filter((s) => s.done && !s.claimed)) {
    await api(`/steps/${step.id}/claim`, { method: "POST" });
    got.push({ step, way: `${took + got.length + 1} з ${steps.length}` });
  }
  return got;
}
