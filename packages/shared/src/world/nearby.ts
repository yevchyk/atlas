import { z } from "zod";

export const nearbyConfigSchema = z.object({
  note: z.string().optional(),
  /** N: how many objects a player sees at once. */
  count: z.number().int().min(1).max(100),
  /** The visible set stays fixed for a window. Must divide the object period, so windows never straddle two periods. */
  windowHours: z.number().int().min(1).max(24),
  searchRadiusMeters: z.number().positive().max(5000),
  /** If fewer than N objects are found, the search widens up to this radius. */
  maxSearchRadiusMeters: z.number().positive().max(10_000),
  /** Travelling this far from where the set was chosen rebuilds it before the window ends. */
  maxDriftMeters: z.number().positive(),
  location: z.object({
    /** The server only trusts a reported position this fresh. */
    maxAgeMinutes: z.number().positive(),
    /** How far (in cells) the asking position may be from the last reported cell. */
    maxCellSteps: z.number().int().min(0).max(10),
  }),
});
export type NearbyConfig = z.infer<typeof nearbyConfigSchema>;

/** Index of the visibility window containing `time` (ms since epoch). */
export function windowOf(time: number, windowHours: number): number {
  return Math.floor(time / (windowHours * 3_600_000));
}

/** Response of GET /world/nearby. */
export interface NearbyObjectView {
  id: string;
  kind: string;
  level: number;
  lat: number;
  lng: number;
  /** Meters from the asking position. */
  distance: number;
}

export interface NearbyResponse {
  /** ISO time when the set is rebuilt at the latest. */
  refreshesAt: string;
  objects: NearbyObjectView[];
}
