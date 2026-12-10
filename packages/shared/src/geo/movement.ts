import { z } from "zod";
import { cellCenter } from "./cells";
import { distanceMeters, type LatLng } from "./geo";

export const movementConfigSchema = z.object({
  note: z.string().optional(),
  /** Faster than this between two reports is impossible. 300 m/s ≈ 1080 km/h, above airliners. */
  maxSpeedMps: z.number().positive(),
  /** Distance always allowed regardless of time: cell size plus GPS jitter. */
  slackMeters: z.number().min(0),
});
export type MovementConfig = z.infer<typeof movementConfigSchema>;

export interface MovementCheck {
  ok: boolean;
  /** Meters from the previous cell's centre to the new point. */
  distanceMeters: number;
  elapsedSeconds: number;
  /** Speed needed to cover the distance beyond the slack, m/s. */
  speedMps: number;
}

/**
 * Whether a player could have got from the previously reported cell to `to` in the time between reports.
 * Pure: the server calls it with what it stored.
 */
export function checkMovement(
  from: { cell: string; at: number },
  to: { point: LatLng; at: number },
  config: MovementConfig,
): MovementCheck {
  const distance = distanceMeters(cellCenter(from.cell), to.point);
  const elapsedSeconds = Math.max(0, (to.at - from.at) / 1000);
  const beyondSlack = Math.max(0, distance - config.slackMeters);
  const speedMps = beyondSlack === 0 ? 0 : beyondSlack / Math.max(elapsedSeconds, 1);
  return {
    ok: speedMps <= config.maxSpeedMps,
    distanceMeters: Math.round(distance),
    elapsedSeconds: Math.round(elapsedSeconds),
    speedMps: Math.round(speedMps * 10) / 10,
  };
}
