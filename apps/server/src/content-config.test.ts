import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { battleRulesSchema } from "@atlas/battle";
import {
  castleRulesSchema,
  forbiddenConfigSchema,
  heroConfigSchema,
  movementConfigSchema,
  nearbyConfigSchema,
  outpostConfigSchema,
  terrainConfigSchema,
  worldObjectsConfigSchema,
} from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { battleKinds, loadBattleConfig } from "./battles/config";
import { loadCastleRules } from "./castle/config";
import { loadHeroConfig } from "./heroes/config";
import { loadMovementConfig } from "./location/movement-config";
import { loadOutpostConfig } from "./outposts/config";
import { forbiddenConfigHash, loadForbiddenConfig } from "./world/forbidden-config";
import { loadNearbyConfig } from "./world/nearby-config";
import { loadObjectsConfig } from "./world/objects-config";
import { loadTerrainConfig } from "./world/terrain-config";

const contentDir = fileURLToPath(new URL("../../../content/", import.meta.url));
const text = (path: string) => readFileSync(`${contentDir}${path}`, "utf8");
const json = (path: string) => JSON.parse(text(path));
const sha16 = (...parts: string[]) => {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(part);
  return hash.digest("hex").slice(0, 16);
};

/** Each loader, the content file it reads and the schema it must agree with. */
const loaders = [
  { name: "loadCastleRules", load: loadCastleRules, file: "castle/rules.json", schema: castleRulesSchema },
  { name: "loadHeroConfig", load: loadHeroConfig, file: "heroes.json", schema: heroConfigSchema },
  { name: "loadMovementConfig", load: loadMovementConfig, file: "world/movement.json", schema: movementConfigSchema },
  { name: "loadOutpostConfig", load: loadOutpostConfig, file: "world/outposts.json", schema: outpostConfigSchema },
  { name: "loadNearbyConfig", load: loadNearbyConfig, file: "world/nearby.json", schema: nearbyConfigSchema },
  {
    name: "loadForbiddenConfig",
    load: loadForbiddenConfig,
    file: "world/forbidden.json",
    schema: forbiddenConfigSchema,
  },
  {
    name: "loadTerrainConfig",
    load: () => loadTerrainConfig().config,
    file: "world/terrain.json",
    schema: terrainConfigSchema,
  },
  {
    name: "loadObjectsConfig",
    load: () => loadObjectsConfig().config,
    file: "world/objects.json",
    schema: worldObjectsConfigSchema,
  },
  {
    name: "loadBattleConfig().rules",
    load: () => loadBattleConfig().rules,
    file: "battle/rules.json",
    schema: battleRulesSchema,
  },
] as const;

describe("content config loaders", () => {
  it.each(loaders)("$name returns $file parsed by its schema", ({ load, file, schema }) => {
    expect(load()).toEqual(schema.parse(json(file)));
  });

  it.each(loaders)("$name reads the file once and returns the same object afterwards", ({ load }) => {
    expect(load()).toBe(load());
  });

  it("loadBattleConfig keeps rules and timing together and caches both", () => {
    const first = loadBattleConfig();
    expect(loadBattleConfig()).toBe(first);
    expect(first.rules).toBe(loadBattleConfig().rules);
    expect(first.timing).toBe(loadBattleConfig().timing);
  });
});

describe("battle timing", () => {
  const timing = loadBattleConfig().timing;

  it("matches content/battle/timing.json", () => {
    const file = json("battle/timing.json");
    expect(timing.turnSeconds).toEqual(file.turnSeconds);
    expect(timing.startMaxCellSteps).toBe(file.startMaxCellSteps);
    expect(timing.startLocationMaxAgeMinutes).toBe(file.startLocationMaxAgeMinutes);
  });

  it("has a positive turn length for every battle kind and no others", () => {
    expect(Object.keys(timing.turnSeconds).sort()).toEqual([...battleKinds].sort());
    for (const kind of battleKinds) expect(timing.turnSeconds[kind]).toBeGreaterThan(0);
  });

  it("asks for a whole number of cells, from 0", () => {
    expect(Number.isInteger(timing.startMaxCellSteps)).toBe(true);
    expect(timing.startMaxCellSteps).toBeGreaterThanOrEqual(0);
    expect(timing.startLocationMaxAgeMinutes).toBeGreaterThan(0);
  });
});

describe("world config hashes", () => {
  const hex16 = /^[0-9a-f]{16}$/;

  it("terrain hash is the first 16 hex of sha256 of terrain.json as written", () => {
    expect(loadTerrainConfig().hash).toMatch(hex16);
    expect(loadTerrainConfig().hash).toBe(sha16(text("world/terrain.json")));
  });

  it("forbidden hash is the first 16 hex of sha256 of forbidden.json as written", () => {
    expect(forbiddenConfigHash()).toMatch(hex16);
    expect(forbiddenConfigHash()).toBe(sha16(text("world/forbidden.json")));
  });

  it("objects hash covers objects.json, the terrain hash and the forbidden hash, in that order", () => {
    const objects = text("world/objects.json");
    const terrain = loadTerrainConfig().hash;
    const forbidden = forbiddenConfigHash();
    expect(loadObjectsConfig().hash).toMatch(hex16);
    expect(loadObjectsConfig().hash).toBe(sha16(objects, terrain, forbidden));
    // Generation must be redrawn when terrain or forbidden zones change, not only objects.json.
    expect(loadObjectsConfig().hash).not.toBe(sha16(objects));
    expect(loadObjectsConfig().hash).not.toBe(sha16(objects, terrain));
    expect(loadObjectsConfig().hash).not.toBe(sha16(objects, forbidden, terrain));
  });

  it("a one-byte change in any input gives a different objects hash", () => {
    const objects = text("world/objects.json");
    const terrain = loadTerrainConfig().hash;
    const forbidden = forbiddenConfigHash();
    const actual = loadObjectsConfig().hash;
    expect(sha16(`${objects} `, terrain, forbidden)).not.toBe(actual);
    expect(sha16(objects, sha16(`${text("world/terrain.json")} `), forbidden)).not.toBe(actual);
    expect(sha16(objects, terrain, sha16(`${text("world/forbidden.json")} `))).not.toBe(actual);
  });

  it("the three hashes are distinct and stable across calls", () => {
    const hashes = [loadTerrainConfig().hash, forbiddenConfigHash(), loadObjectsConfig().hash];
    expect(new Set(hashes).size).toBe(3);
    expect([loadTerrainConfig().hash, forbiddenConfigHash(), loadObjectsConfig().hash]).toEqual(hashes);
  });
});
