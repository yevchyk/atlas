import type { Balances, ResourceId, StepsView } from "@atlas/shared";
import { api } from "../api";

/** Takes the rewards of all first steps that are done, for pages far from the map; null when nothing waited. */
export async function claimDone(): Promise<Partial<Balances> | null> {
  const { steps } = await api<StepsView>("/steps");
  const got: Partial<Record<ResourceId, number>> = {};
  for (const step of steps.filter((s) => s.done && !s.claimed)) {
    await api(`/steps/${step.id}/claim`, { method: "POST" });
    for (const [id, n] of Object.entries(step.reward)) got[id as ResourceId] = (got[id as ResourceId] ?? 0) + (n ?? 0);
  }
  return Object.keys(got).length > 0 ? got : null;
}
