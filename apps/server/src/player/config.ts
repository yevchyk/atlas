import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type FirstStep, firstStepsSchema, type PlayerRules, playerRulesSchema } from "@atlas/shared";

const read = (file: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../../../content/${file}`, import.meta.url)), "utf8"));

let cached: { rules: PlayerRules; steps: FirstStep[] } | undefined;

/** content/player.json and content/steps.json, checked once per process. */
export function loadPlayerConfig(): { rules: PlayerRules; steps: FirstStep[] } {
  cached ??= {
    rules: playerRulesSchema.parse(read("player.json")),
    steps: firstStepsSchema.parse(read("steps.json")).steps,
  };
  return cached;
}
