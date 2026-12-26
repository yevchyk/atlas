import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type GuardRules, guardRulesSchema, type SightRules, sightRulesSchema } from "@atlas/shared";

const read = (file: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../../../content/world/${file}`, import.meta.url)), "utf8"));

let cached: { rules: GuardRules; sights: SightRules } | undefined;

/** «Варта» and which points of the map are sights. */
export function loadGuards(): { rules: GuardRules; sights: SightRules } {
  cached ??= {
    rules: guardRulesSchema.parse(read("guards.json")),
    sights: sightRulesSchema.parse(read("landmarks.json")),
  };
  return cached;
}
