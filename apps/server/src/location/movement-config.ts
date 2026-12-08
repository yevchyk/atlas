import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type MovementConfig, movementConfigSchema } from "@atlas/shared";

const file = fileURLToPath(new URL("../../../../content/world/movement.json", import.meta.url));

let cached: MovementConfig | undefined;

/** Reads and validates content/world/movement.json once per process. */
export function loadMovementConfig(): MovementConfig {
  cached ??= movementConfigSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  return cached;
}
