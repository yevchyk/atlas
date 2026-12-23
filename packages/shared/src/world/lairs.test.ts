import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { lairConfigSchema, lairStackCap, lairStackCount, planLair, playerLairPool } from "./lairs";
import { worldObjectsConfigSchema } from "./objects";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const read = (file: string) => JSON.parse(readFileSync(resolve(repoRoot, file), "utf8"));
const config = lairConfigSchema.parse(read("content/world/lairs.json"));

describe("content/world/lairs.json", () => {
  it("names only existing creatures", () => {
    const creatures = new Set(readdirSync(resolve(repoRoot, "content/creatures")).map((f) => f.replace(/\.json$/, "")));
    for (const entries of Object.values(config.byTerrain))
      for (const e of entries) expect(creatures).toContain(e.creature);
  });

  it("lairs exist among the world objects on every terrain", () => {
    const lair = worldObjectsConfigSchema
      .parse(read("content/world/objects.json"))
      .objects.find((o) => o.id === "lair");
    expect(lair?.resource).toBeNull();
    expect(Object.keys(lair?.terrainWeights ?? {})).toHaveLength(7);
  });
});

describe("planLair", () => {
  it("is fixed by the object id", () => {
    expect(planLair("cell-1-0", "forest", 2, config)).toEqual(planLair("cell-1-0", "forest", 2, config));
    const lineUps = new Set(
      Array.from({ length: 30 }, (_, i) => JSON.stringify(planLair(`cell-${i}-0`, "meadow", 3, config))),
    );
    expect(lineUps.size).toBeGreaterThan(3);
  });

  it("has as many stacks as its level, with creatures of the terrain", () => {
    expect(planLair("x", "forest", 1, config)).toHaveLength(1);
    expect(planLair("x", "forest", 3, config)).toHaveLength(3);
    for (let i = 0; i < 20; i++) {
      for (const stack of planLair(`ind-${i}`, "industrial", 3, config)) {
        expect(["cog-gunner", "moss-sentinel"]).toContain(stack.creatureId);
      }
    }
  });
});

describe("growth", () => {
  it("grows every hour and stops at the cap", () => {
    expect(lairStackCount(2, 0, config)).toBe(4);
    expect(lairStackCount(2, 1, config)).toBe(5);
    expect(lairStackCount(2, 3.9, config)).toBe(7);
    expect(lairStackCount(2, 1000, config)).toBe(lairStackCap(2, config));
    expect(lairStackCap(2, config)).toBe(12);
    expect(lairStackCount(1, -5, config)).toBe(3);
  });
});

describe("playerLairPool", () => {
  it("gives each player creature its weight while there are few", () => {
    expect(playerLairPool(["ugc-b", "ugc-a"], 5, 0.5, 0.25)).toEqual([
      { creature: "ugc-a", weight: 0.5 },
      { creature: "ugc-b", weight: 0.5 },
    ]);
  });

  it("never lets player creatures take more than the share of the pool", () => {
    const ids = Array.from({ length: 100 }, (_, i) => `ugc-${i}`);
    const pool = playerLairPool(ids, 6, 0.5, 0.25);
    const total = pool.reduce((sum, p) => sum + p.weight, 0);
    expect(total / (total + 6)).toBeCloseTo(0.25);
  });

  it("adds nothing without player creatures", () => {
    expect(playerLairPool([], 5, 0.5, 0.25)).toEqual([]);
  });
});
