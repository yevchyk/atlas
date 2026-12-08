/**
 * Battle engine: pure TypeScript, no graphics, no I/O.
 * Runs on the server to resolve battles and in the client to replay them.
 * The engine itself arrives in phase 2; for now it exposes the deterministic RNG it will use.
 */
export * from "./rng";
