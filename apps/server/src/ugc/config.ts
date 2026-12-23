import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type UgcRules, ugcRulesSchema } from "@atlas/shared";

const file = fileURLToPath(new URL("../../../../content/ugc/rules.json", import.meta.url));
let cached: UgcRules | undefined;

/** Reads and validates content/ugc/rules.json once per process. */
export function loadUgcRules(): UgcRules {
  cached ??= ugcRulesSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  return cached;
}
