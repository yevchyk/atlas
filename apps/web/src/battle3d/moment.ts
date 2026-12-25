import type { Chance } from "./chance";

/** The place on the screen for a good moment. */
export interface Slot {
  chance: Chance | null;
  /** When it came, and before when the next one does not come; milliseconds. */
  came: number;
  rests: number;
}

/** So long a good moment waits for a finger, and the next one does not come. */
export const WAIT_MS = 7_000;
export const REST_MS = 20_000;
/** In the first battles somebody calls all the time. */
export const EAGER_MS = 5_000;

/**
 * What the slot shows now. One moment stays till its time is up or till it is worth nothing any more: another one,
 * even a better one, would jump from under the finger.
 * @param find moments worth showing; `soft` asks for those that are still good enough to stay
 * @param rest how long nobody calls after this one
 */
export function turnSlot(slot: Slot, find: (soft: boolean) => readonly Chance[], now: number, rest = REST_MS): Slot {
  if (slot.chance) {
    const { key, text } = slot.chance;
    const still = now - slot.came < WAIT_MS ? find(true).find((c) => c.key === key) : undefined;
    if (!still) return { chance: null, came: slot.came, rests: now + rest };
    return still.text === text ? slot : { ...slot, chance: still };
  }
  if (now < slot.rests) return slot;
  const [chance] = find(false);
  return chance ? { chance, came: now, rests: slot.rests } : slot;
}
