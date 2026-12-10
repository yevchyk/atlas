import { type CellId, cellSteps } from "@atlas/shared";
import type { Pool } from "../db/pool";
import { getPlayerCell } from "./store";

export type PresenceProblem = "location_required" | "too_far";

function withinSteps(a: CellId, b: CellId, max: number): boolean {
  try {
    return cellSteps(a, b) <= max;
  } catch {
    return false;
  }
}

/**
 * Is the player near `cell` right now? They must have reported a position at most `maxAgeMinutes`
 * ago (real time, not game time) in a cell at most `maxSteps` cells from `cell`. Null means yes.
 */
export async function presenceProblem(
  pool: Pool,
  playerId: string,
  cell: CellId,
  limits: { maxAgeMinutes: number; maxSteps: number },
): Promise<PresenceProblem | null> {
  const stored = await getPlayerCell(pool, playerId);
  const ageMinutes = stored ? (Date.now() - stored.updatedAt.getTime()) / 60_000 : Number.POSITIVE_INFINITY;
  if (!stored || ageMinutes > limits.maxAgeMinutes) return "location_required";
  return withinSteps(stored.cell, cell, limits.maxSteps) ? null : "too_far";
}
