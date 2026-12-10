import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type CastleRules, castleRulesSchema } from "@atlas/shared";

const file = fileURLToPath(new URL("../../../../content/castle/rules.json", import.meta.url));

let cached: CastleRules | undefined;

/** Reads and validates content/castle/rules.json once per process. */
export function loadCastleRules(): CastleRules {
  cached ??= castleRulesSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  return cached;
}
