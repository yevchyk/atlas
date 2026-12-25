import { z } from "zod";
import type { WalletChanges } from "../economy/wallet";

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
  /** Kinds that are always in the set, if the search finds any: the nearest one takes the last place. */
  always: z.array(z.string().min(1)).default([]),
  /**
   * Until a player has beaten their first lair, one of this kind and level stands within reach. Where none does by
   * itself, the server puts one there for this player alone.
   */
  novice: z
    .object({
      kind: z.literal("lair"),
      level: z.number().int().min(1).max(3),
      minMeters: z.number().positive(),
      maxMeters: z.number().positive(),
    })
    .refine((n) => n.minMeters < n.maxMeters),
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
  /** Only a lair: what it is like, and the troop whose face it has. */
  name?: string;
  face?: string;
  /** The beast of the day: seen from anywhere in its district. */
  beast?: true;
  /** What a hand takes here: a mill or a fair the player has not emptied yet. */
  handful?: WalletChanges;
}

export interface NearbyResponse {
  /** ISO time when the set is rebuilt at the latest. */
  refreshesAt: string;
  objects: NearbyObjectView[];
  /** How many handfuls more can be taken in this period of objects. */
  handfuls: number;
}
