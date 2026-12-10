import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type WorldObjectsConfig, worldObjectsConfigSchema } from "@atlas/shared";
import { forbiddenConfigHash } from "./forbidden-config";
import { loadTerrainConfig } from "./terrain-config";

const objectsFile = fileURLToPath(new URL("../../../../content/world/objects.json", import.meta.url));

let cached: { config: WorldObjectsConfig; hash: string } | undefined;

/**
 * content/world/objects.json, validated, plus a hash of everything that shapes generation
 * (objects, terrain rules, forbidden zones): change any of them and cells get redrawn.
 */
export function loadObjectsConfig(): { config: WorldObjectsConfig; hash: string } {
  if (!cached) {
    const text = readFileSync(objectsFile, "utf8");
    const hash = createHash("sha256")
      .update(text)
      .update(loadTerrainConfig().hash)
      .update(forbiddenConfigHash())
      .digest("hex")
      .slice(0, 16);
    cached = { config: worldObjectsConfigSchema.parse(JSON.parse(text)), hash };
  }
  return cached;
}
