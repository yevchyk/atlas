import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type HeroConfig, heroConfigSchema } from "@atlas/shared";

const file = fileURLToPath(new URL("../../../../content/heroes.json", import.meta.url));

let cached: HeroConfig | undefined;

/** Reads and validates content/heroes.json once per process. */
export function loadHeroConfig(): HeroConfig {
  cached ??= heroConfigSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  return cached;
}
