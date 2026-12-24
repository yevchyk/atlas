import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { terrainIds } from "../content/schemas";
import { areaClassOf, type CellMeasurement, classifyTerrain, terrainConfigSchema } from "./terrain";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const raw = JSON.parse(readFileSync(resolve(repoRoot, "content/world/terrain.json"), "utf8"));
const config = terrainConfigSchema.parse(raw);

const empty: CellMeasurement = { coverage: {}, mountainPoints: 0, placeDistances: {} };
const classify = (m: Partial<CellMeasurement>) => classifyTerrain({ ...empty, ...m }, config);

describe("content/world/terrain.json", () => {
  it("is valid", () => {
    expect(terrainConfigSchema.safeParse(raw).success).toBe(true);
  });

  it("has exactly the terrain kinds content schemas know (terrainIds)", () => {
    expect(config.kinds.map((k) => k.id).sort()).toEqual([...terrainIds].sort());
  });

  it("rejects unknown terrain kinds", () => {
    const broken = structuredClone(raw);
    broken.areaClasses[0].terrain = "lava";
    expect(terrainConfigSchema.safeParse(broken).success).toBe(false);
  });
});

describe("areaClassOf", () => {
  it("maps OSM tags to area classes", () => {
    expect(areaClassOf({ landuse: "forest" }, config)).toBe("forest");
    expect(areaClassOf({ natural: "wood" }, config)).toBe("forest");
    expect(areaClassOf({ natural: "water", water: "lake" }, config)).toBe("water");
    expect(areaClassOf({ water: "pond" }, config)).toBe("water");
    expect(areaClassOf({ landuse: "industrial" }, config)).toBe("industrial");
    expect(areaClassOf({ landuse: "retail" }, config)).toBe("commercial");
    expect(areaClassOf({ landuse: "farmland" }, config)).toBe("meadow");
    expect(areaClassOf({ amenity: "parking" }, config)).toBeNull();
  });
});

describe("classifyTerrain", () => {
  it("picks the dominant area class", () => {
    expect(classify({ coverage: { forest: 0.7, meadow: 0.2 } }).terrain).toBe("forest");
    expect(classify({ coverage: { residential: 0.6, commercial: 0.1 } }).terrain).toBe("residential");
    expect(classify({ coverage: { industrial: 0.4, residential: 0.3 } }).terrain).toBe("industrial");
  });

  it("makes a cell water when water covers half of it", () => {
    const result = classify({ coverage: { water: 0.5, forest: 0.5 } });
    expect(result).toMatchObject({ terrain: "water", reason: "water" });
  });

  it("falls back to meadow when almost nothing is mapped", () => {
    expect(classify({ coverage: { forest: 0.1 } })).toMatchObject({ terrain: "meadow", reason: "fallback" });
    expect(classify({})).toMatchObject({ terrain: "meadow", reason: "fallback" });
  });

  it("turns cells near a town or city node into the centre, but not its rivers and woods", () => {
    expect(classify({ coverage: { residential: 0.8 }, placeDistances: { town: 400 } }).terrain).toBe("center");
    expect(classify({ coverage: { residential: 0.8 }, placeDistances: { town: 900 } }).terrain).toBe("residential");
    expect(classify({ coverage: { residential: 0.8 }, placeDistances: { city: 900 } }).terrain).toBe("center");
    expect(classify({ coverage: { forest: 0.9 }, placeDistances: { city: 100 } }).terrain).toBe("forest");
  });

  it("lets a river, a park and a factory in a town be what they are", () => {
    const city = { city: 300 };
    expect(classify({ coverage: { residential: 0.8, water: 0.1 }, placeDistances: city })).toMatchObject({
      terrain: "water",
      reason: "character",
    });
    expect(classify({ coverage: { residential: 0.5, meadow: 0.4 }, placeDistances: city }).terrain).toBe("meadow");
    expect(classify({ coverage: { residential: 0.6, industrial: 0.3 } }).terrain).toBe("industrial");
    expect(classify({ coverage: { residential: 0.9, water: 0.01 }, placeDistances: city }).terrain).toBe("center");
    // A brook does not make a field a river.
    expect(classify({ coverage: { meadow: 0.8, water: 0.1 } }).terrain).toBe("meadow");
  });

  it("makes forest and open land with several peaks nearby mountains, but keeps villages", () => {
    expect(classify({ coverage: { forest: 0.8 }, mountainPoints: 2 }).terrain).toBe("mountains");
    expect(classify({ mountainPoints: 3 }).terrain).toBe("mountains");
    expect(classify({ mountainPoints: 1 }).terrain).toBe("meadow");
    expect(classify({ coverage: { residential: 0.5 }, mountainPoints: 5 }).terrain).toBe("residential");
  });

  it("counts unmapped land next to a village as part of it", () => {
    expect(classify({ placeDistances: { village: 200 } })).toMatchObject({
      terrain: "residential",
      reason: "settlement",
    });
    expect(classify({ placeDistances: { village: 400 } }).terrain).toBe("meadow");
    expect(classify({ coverage: { forest: 0.9 }, placeDistances: { village: 50 } }).terrain).toBe("forest");
  });

  it("treats rock and quarries as mountains", () => {
    expect(classify({ coverage: { rock: 0.5 } }).terrain).toBe("mountains");
  });

  it("breaks ties toward the earlier (more specific) class", () => {
    expect(classify({ coverage: { meadow: 0.3, forest: 0.3 } }).terrain).toBe("forest");
  });
});
