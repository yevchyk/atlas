import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type ForbiddenConfig, forbiddenConfigSchema } from "@atlas/shared";

const forbiddenFile = fileURLToPath(new URL("../../../../content/world/forbidden.json", import.meta.url));

let cached: { config: ForbiddenConfig; hash: string } | undefined;

function load() {
  if (!cached) {
    const text = readFileSync(forbiddenFile, "utf8");
    cached = {
      config: forbiddenConfigSchema.parse(JSON.parse(text)),
      hash: createHash("sha256").update(text).digest("hex").slice(0, 16),
    };
  }
  return cached;
}

/** Reads and validates content/world/forbidden.json once per process. */
export function loadForbiddenConfig(): ForbiddenConfig {
  return load().config;
}

/** Changes whenever forbidden.json changes, so generated objects get redrawn. */
export function forbiddenConfigHash(): string {
  return load().hash;
}
