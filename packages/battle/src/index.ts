/**
 * Battle engine: pure TypeScript, no graphics, no I/O.
 * Runs on the server to resolve battles and in the client to replay them.
 * Randomness only from the seeded RNG kept in the state, so a battle can be saved and resumed.
 */
export * from "./battle";
export * from "./replay";
export * from "./rng";
export * from "./rules";
export * from "./strategies";
export * from "./types";
