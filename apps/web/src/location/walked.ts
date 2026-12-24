import { distanceMeters, type LatLng } from "@atlas/shared";
import { type PlayerPosition, subscribePosition } from "./store";

/**
 * How far the player has walked. Counted on the phone and kept on the phone: the server knows only the cell a
 * player is in now, and never a way they have gone.
 */
export interface Walked {
  /** Metres since the very beginning. */
  total: number;
  /** Metres by day of the phone, the last week. */
  days: Record<string, number>;
}

/** A fix worse than this says too little about a step. */
const WORST_M = 60;
/** Standing still, a phone wanders by some metres. */
const LEAST_M = 18;
/** Faster than this is a ride, not a walk. */
const FASTEST_MPS = 3.5;
const DAYS = 7;
const key = "atlas.walked";

export interface Anchor extends LatLng {
  at: number;
}

export const dayOf = (at: number): string => new Date(at).toLocaleDateString("sv-SE");

/** One more fix: the metres it adds, and the point to count from next. */
export function step(from: Anchor | null, fix: Anchor & { accuracy?: number }): { metres: number; anchor: Anchor } {
  const here = { lat: fix.lat, lng: fix.lng, at: fix.at };
  if (from && (fix.accuracy ?? 0) > WORST_M) return { metres: 0, anchor: from };
  if (!from) return { metres: 0, anchor: here };
  const metres = distanceMeters(from, fix);
  if (metres < Math.max(LEAST_M, fix.accuracy ?? 0)) return { metres: 0, anchor: from };
  const seconds = Math.max(1, (fix.at - from.at) / 1000);
  return { metres: metres / seconds > FASTEST_MPS ? 0 : metres, anchor: here };
}

export function add(walked: Walked, metres: number, day: string): Walked {
  const days = { ...walked.days, [day]: (walked.days[day] ?? 0) + metres };
  const last = Object.keys(days).sort().slice(-DAYS);
  return { total: walked.total + metres, days: Object.fromEntries(last.map((d) => [d, days[d] ?? 0])) };
}

export function getWalked(): Walked {
  try {
    const known = JSON.parse(localStorage.getItem(key) ?? "null") as Walked | null;
    if (known && Number.isFinite(known.total) && known.days) return known;
  } catch {
    // Nothing is written yet, or a private window: counted from here on.
  }
  return { total: 0, days: {} };
}

/** Counts while the game is open. Returns the way to stop. */
export function countSteps(): () => void {
  let anchor: Anchor | null = null;
  return subscribePosition((position: PlayerPosition | null) => {
    if (!position) return;
    const next = step(anchor, position);
    anchor = next.anchor;
    if (next.metres === 0) return;
    try {
      localStorage.setItem(key, JSON.stringify(add(getWalked(), next.metres, dayOf(position.at))));
    } catch {
      // A private window walks for nothing.
    }
  });
}
