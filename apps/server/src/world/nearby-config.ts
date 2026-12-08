import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type NearbyConfig, nearbyConfigSchema } from "@atlas/shared";

const nearbyFile = fileURLToPath(new URL("../../../../content/world/nearby.json", import.meta.url));

let cached: NearbyConfig | undefined;

/** Reads and validates content/world/nearby.json once per process. */
export function loadNearbyConfig(): NearbyConfig {
  cached ??= nearbyConfigSchema.parse(JSON.parse(readFileSync(nearbyFile, "utf8")));
  return cached;
}
