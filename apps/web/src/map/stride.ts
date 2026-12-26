import { distanceMeters, type LatLng } from "@atlas/shared";

/** Metres from the last footprint that make a new one: a phone that lies still wanders less than that. */
const STEP_M = 15;
/** So many footprints one after another are a walk. */
const STEPS = 2;
/** Whoever has left no footprint for so long stands. */
export const REST_MS = 25_000;

/** The last footprint. It lives in the memory of this page, is written nowhere and told to nobody. */
export interface Stride {
  at: LatLng;
  since: number;
  steps: number;
}

export function stride(last: Stride | null, here: LatLng, now: number): Stride {
  if (!last) return { at: here, since: now, steps: 0 };
  if (distanceMeters(last.at, here) < STEP_M) return last;
  return { at: here, since: now, steps: now - last.since < REST_MS ? last.steps + 1 : 1 };
}

export const walks = (now: Stride | null, at: number): boolean =>
  now !== null && now.steps >= STEPS && at - now.since < REST_MS;
