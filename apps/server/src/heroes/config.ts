import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type HeroConfig, type HeroSkillsConfig, heroConfigSchema, heroSkillsConfigSchema } from "@atlas/shared";

const file = fileURLToPath(new URL("../../../../content/heroes.json", import.meta.url));
const skillsFile = fileURLToPath(new URL("../../../../content/heroes-skills.json", import.meta.url));

let cached: HeroConfig | undefined;

/** Reads and validates content/heroes.json once per process. */
export function loadHeroConfig(): HeroConfig {
  cached ??= heroConfigSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  return cached;
}

let cachedSkills: HeroSkillsConfig | undefined;

/** Reads and validates content/heroes-skills.json once per process. */
export function loadHeroSkills(): HeroSkillsConfig {
  cachedSkills ??= heroSkillsConfigSchema.parse(JSON.parse(readFileSync(skillsFile, "utf8")));
  return cachedSkills;
}
