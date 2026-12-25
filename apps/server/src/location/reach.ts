import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type Reach, reachSchema } from "@atlas/shared";

const file = fileURLToPath(new URL("../../../../content/world/reach.json", import.meta.url));

let cached: Reach | undefined;

/** How far a player reaches, the same for everything on the map. */
export function loadReach(): Reach {
  cached ??= reachSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  return cached;
}
