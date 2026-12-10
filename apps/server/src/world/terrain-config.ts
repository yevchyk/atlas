import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type TerrainConfig, terrainConfigSchema } from "@atlas/shared";

const terrainFile = fileURLToPath(new URL("../../../../content/world/terrain.json", import.meta.url));

export interface LoadedTerrainConfig {
  config: TerrainConfig;
  /** Changes whenever terrain.json changes, so cached cells get reclassified. */
  hash: string;
}

let cached: LoadedTerrainConfig | undefined;

/** Reads and validates content/world/terrain.json once per process. */
export function loadTerrainConfig(): LoadedTerrainConfig {
  if (cached) return cached;
  const text = readFileSync(terrainFile, "utf8");
  const config = terrainConfigSchema.parse(JSON.parse(text));
  const hash = createHash("sha256").update(text).digest("hex").slice(0, 16);
  cached = { config, hash };
  return cached;
}
