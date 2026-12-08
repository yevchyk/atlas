/**
 * The battle engine's randomness is the shared deterministic RNG (packages/shared/src/random/rng.ts),
 * so world generation and battles use the same, tested generator.
 */
export { createRng, type Rng, seedFromString } from "@atlas/shared";
