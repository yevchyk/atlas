import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type OutpostConfig, outpostConfigSchema } from "@atlas/shared";

const file = fileURLToPath(new URL("../../../../content/world/outposts.json", import.meta.url));

let cached: OutpostConfig | undefined;

/** Reads and validates content/world/outposts.json once per process. */
export function loadOutpostConfig(): OutpostConfig {
  cached ??= outpostConfigSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  return cached;
}
