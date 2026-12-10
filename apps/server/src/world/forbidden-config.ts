import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type ForbiddenConfig, forbiddenConfigSchema } from "@atlas/shared";

const forbiddenFile = fileURLToPath(new URL("../../../../content/world/forbidden.json", import.meta.url));

let cached: ForbiddenConfig | undefined;

/** Reads and validates content/world/forbidden.json once per process. */
export function loadForbiddenConfig(): ForbiddenConfig {
  cached ??= forbiddenConfigSchema.parse(JSON.parse(readFileSync(forbiddenFile, "utf8")));
  return cached;
}
