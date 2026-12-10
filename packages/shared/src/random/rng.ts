/**
 * Deterministic random numbers for the battle engine and world generation.
 * Same seed, same sequence: the server resolves a battle and the client replays it
 * from the same inputs without storing video or every roll; a world cell generates
 * the same objects for the same period.
 */
export interface Rng {
  /** Float in [0, 1). */
  next(): number;
  /** Integer in [min, max], inclusive. */
  int(min: number, max: number): number;
  /** True with the given probability (0..1). */
  chance(probability: number): boolean;
  /**
   * The generator's position. `createRng(rng.state())` continues the exact same sequence,
   * so a battle can be saved between two moves and resumed later on another machine.
   */
  state(): number;
}

/** mulberry32: small, fast, good enough for game rolls. Not for security. */
export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int(min, max) {
      if (max < min) throw new RangeError(`max (${max}) < min (${min})`);
      return min + Math.floor(next() * (max - min + 1));
    },
    chance(probability) {
      return next() < probability;
    },
    state() {
      return state;
    },
  };
}

/** Derives a stable 32-bit seed from a string, e.g. a battle id. */
export function seedFromString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Picks an index with probability proportional to its weight. Zero and negative weights are never picked. */
export function pickWeighted(rng: Rng, weights: readonly number[]): number {
  const total = weights.reduce((sum, w) => sum + Math.max(0, w), 0);
  if (total <= 0) throw new RangeError("pickWeighted needs at least one positive weight");
  let roll = rng.next() * total;
  for (let i = 0; i < weights.length; i++) {
    const weight = Math.max(0, weights[i] ?? 0);
    if (weight === 0) continue;
    if (roll < weight) return i;
    roll -= weight;
  }
  // Floating point leftovers: the last positive weight.
  for (let i = weights.length - 1; i >= 0; i--) if ((weights[i] ?? 0) > 0) return i;
  return 0;
}
