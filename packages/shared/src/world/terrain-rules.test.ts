import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  type CellMeasurement,
  classifyTerrain,
  placeSearch,
  type TerrainConfig,
  tagMatchSchema,
  tagsMatch,
  terrainConfigSchema,
} from "./terrain";

/**
 * The parts of the terrain rules that terrain.test.ts does not reach: the tag matcher shared with
 * the SQL import, the place search radius, the schema's cross-checks and the boundaries of the classifier.
 */

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const raw = JSON.parse(readFileSync(resolve(repoRoot, "content/world/terrain.json"), "utf8"));
const config = terrainConfigSchema.parse(raw);

const empty: CellMeasurement = { coverage: {}, mountainPoints: 0, placeDistances: {} };
const classify = (m: Partial<CellMeasurement>, with_: TerrainConfig = config) =>
  classifyTerrain({ ...empty, ...m }, with_);

const broken = (change: (c: typeof raw) => void) => {
  const copy = structuredClone(raw);
  change(copy);
  return terrainConfigSchema.safeParse(copy);
};
const messages = (result: ReturnType<typeof terrainConfigSchema.safeParse>) =>
  result.success ? [] : result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);

describe("tagsMatch", () => {
  const matches = [
    { key: "landuse", values: ["forest", "meadow"] },
    { key: "water", values: ["*"] },
  ];

  it("matches a listed value of a key", () => {
    expect(tagsMatch({ landuse: "forest" }, matches)).toBe(true);
    expect(tagsMatch({ landuse: "meadow", name: "Луг" }, matches)).toBe(true);
  });

  it("does not match an unlisted value, another key or no tags", () => {
    expect(tagsMatch({ landuse: "residential" }, matches)).toBe(false);
    expect(tagsMatch({ natural: "forest" }, matches)).toBe(false);
    expect(tagsMatch({}, matches)).toBe(false);
  });

  it("treats * as any value of the key, even an empty one, but still needs the key", () => {
    expect(tagsMatch({ water: "pond" }, matches)).toBe(true);
    expect(tagsMatch({ water: "" }, matches)).toBe(true);
    expect(tagsMatch({ waterway: "river" }, matches)).toBe(false);
  });

  it("compares values exactly: no case folding, no prefixes", () => {
    expect(tagsMatch({ landuse: "Forest" }, matches)).toBe(false);
    expect(tagsMatch({ landuse: "forest;meadow" }, matches)).toBe(false);
    expect(tagsMatch({ landuse: "fores" }, matches)).toBe(false);
  });

  it("matches nothing with no rules", () => {
    expect(tagsMatch({ landuse: "forest" }, [])).toBe(false);
  });

  it("is what the content rules need: each class matches its own tags and the classes do not steal each other's", () => {
    for (const areaClass of config.areaClasses) {
      for (const m of areaClass.match) {
        const value = m.values[0] === "*" ? "anything" : (m.values[0] as string);
        const first = config.areaClasses.find((c) => tagsMatch({ [m.key]: value }, c.match));
        expect(first?.id, `${m.key}=${value}`).toBe(areaClass.id);
      }
    }
  });
});

describe("tagMatchSchema", () => {
  it("needs a key and at least one non-empty value", () => {
    expect(tagMatchSchema.safeParse({ key: "landuse", values: ["forest"] }).success).toBe(true);
    expect(tagMatchSchema.safeParse({ key: "", values: ["forest"] }).success).toBe(false);
    expect(tagMatchSchema.safeParse({ key: "landuse", values: [] }).success).toBe(false);
    expect(tagMatchSchema.safeParse({ key: "landuse", values: [""] }).success).toBe(false);
    expect(tagMatchSchema.safeParse({ key: "landuse" }).success).toBe(false);
  });
});

describe("placeSearch", () => {
  it("asks for every place type the centre and settlement rules use, within the widest radius", () => {
    const search = placeSearch(config);
    expect(search.types.sort()).toEqual(["city", "hamlet", "town", "village"]);
    expect(search.radiusMeters).toBe(1500);
  });

  it("finds every place the classifier would act on: at its radius it is found, past the search it never matters", () => {
    const { radiusMeters } = placeSearch(config);
    const radii = { ...config.rules.settlement.placeRadiusMeters, ...config.rules.center.placeRadiusMeters };
    for (const [place, radius] of Object.entries(radii)) expect(radius, place).toBeLessThanOrEqual(radiusMeters);
  });

  it("works with content where no place type is in both rules (placeSearch keeps only one radius per type)", () => {
    const center = Object.keys(config.rules.center.placeRadiusMeters);
    const settlement = Object.keys(config.rules.settlement.placeRadiusMeters);
    expect(center.filter((type) => settlement.includes(type))).toEqual([]);
  });

  it("searches nothing when no rule needs places", () => {
    const none = structuredClone(config);
    none.rules.settlement.placeRadiusMeters = {};
    none.rules.center.placeRadiusMeters = {};
    expect(placeSearch(none)).toEqual({ types: [], radiusMeters: 0 });
  });
});

describe("terrainConfigSchema cross-checks", () => {
  it("rejects an unknown kind as fallback, settlement terrain or in a notOver list, and says where", () => {
    expect(messages(broken((c) => (c.rules.fallback = "lava")))).toEqual([
      'rules.fallback: unknown terrain kind "lava"',
    ]);
    expect(messages(broken((c) => (c.rules.settlement.terrain = "lava")))).toEqual([
      'rules.settlement.terrain: unknown terrain kind "lava"',
    ]);
    expect(messages(broken((c) => c.rules.mountains.notOver.push("lava")))).toEqual([
      'rules.mountains.notOver.4: unknown terrain kind "lava"',
    ]);
    expect(messages(broken((c) => c.rules.center.notOver.push("lava")))).toEqual([
      'rules.center.notOver.2: unknown terrain kind "lava"',
    ]);
  });

  it("requires the mountains and center kinds, which the classifier returns by name", () => {
    for (const id of ["mountains", "center"]) {
      const result = broken((c) => {
        c.kinds = c.kinds.filter((k: { id: string }) => k.id !== id);
        // Keep the rest consistent so only the missing kind is reported.
        for (const areaClass of c.areaClasses) if (areaClass.terrain === id) areaClass.terrain = "meadow";
        c.rules.mountains.notOver = c.rules.mountains.notOver.filter((k: string) => k !== id);
        c.rules.center.notOver = c.rules.center.notOver.filter((k: string) => k !== id);
      });
      expect(messages(result), id).toEqual([`kinds: unknown terrain kind "${id}"`]);
    }
  });

  it('requires a "water" area class, which wins over everything', () => {
    const result = broken((c) => {
      c.areaClasses = c.areaClasses.filter((a: { id: string }) => a.id !== "water");
    });
    expect(messages(result)).toEqual(['areaClasses: an area class "water" is required']);
  });

  it("rejects two area classes with the same id", () => {
    const result = broken((c) => {
      c.areaClasses.push({ ...c.areaClasses[1], match: [{ key: "natural", values: ["wood"] }] });
    });
    expect(messages(result)).toEqual(["areaClasses: area class ids must be unique"]);
  });

  it("rejects shares outside 0..1 and ids that are not lower-case identifiers", () => {
    expect(broken((c) => (c.rules.waterDominatesAt = 1.5)).success).toBe(false);
    expect(broken((c) => (c.rules.minCoverage = -0.1)).success).toBe(false);
    expect(broken((c) => (c.areaClasses[1].id = "Forest")).success).toBe(false);
    expect(broken((c) => (c.areaClasses[1].id = "dark-forest")).success).toBe(false);
    expect(broken((c) => (c.rules.mountains.minPoints = 1.5)).success).toBe(false);
    expect(broken((c) => (c.rules.mountains.radiusMeters = 0)).success).toBe(false);
  });
});

describe("classifyTerrain boundaries", () => {
  it("makes water exactly at the threshold, not a hair below", () => {
    expect(classify({ coverage: { water: 0.5 } }).reason).toBe("water");
    expect(classify({ coverage: { water: 0.4999, forest: 0.5001 } })).toMatchObject({
      terrain: "forest",
      dominant: "forest",
      reason: "dominant",
    });
  });

  it("lets water win over a town centre and a mountain range", () => {
    const result = classify({ coverage: { water: 0.6 }, placeDistances: { city: 10 }, mountainPoints: 9 });
    expect(result).toMatchObject({ terrain: "water", reason: "water" });
  });

  it("counts the map as mapped exactly at minCoverage, summing all classes", () => {
    expect(classify({ coverage: { forest: 0.15 } })).toMatchObject({ terrain: "forest", reason: "dominant" });
    expect(classify({ coverage: { forest: 0.08, meadow: 0.07 } })).toMatchObject({
      terrain: "forest",
      reason: "dominant",
    });
    expect(classify({ coverage: { forest: 0.149 } })).toMatchObject({
      terrain: "meadow",
      dominant: "forest",
      reason: "fallback",
    });
  });

  it("ignores coverage of classes it does not know", () => {
    expect(classify({ coverage: { parking: 0.9 } })).toMatchObject({
      terrain: "meadow",
      dominant: null,
      reason: "fallback",
    });
  });

  it("reaches a centre exactly at the place radius, not a metre past it", () => {
    expect(classify({ coverage: { residential: 0.8 }, placeDistances: { town: 600 } }).reason).toBe("center");
    expect(classify({ coverage: { residential: 0.8 }, placeDistances: { town: 601 } }).reason).toBe("dominant");
    expect(classify({ coverage: { residential: 0.8 }, placeDistances: { city: 1500 } }).reason).toBe("center");
  });

  it("does not make a village a centre, however close", () => {
    expect(classify({ coverage: { residential: 0.8 }, placeDistances: { village: 0 } })).toMatchObject({
      terrain: "residential",
      reason: "dominant",
    });
  });

  it("puts a centre ahead of mountains where both apply", () => {
    expect(classify({ coverage: { meadow: 0.8 }, placeDistances: { city: 100 }, mountainPoints: 5 }).reason).toBe(
      "center",
    );
  });

  it("needs minPoints peaks for mountains, and no peaks over towns", () => {
    expect(classify({ coverage: { forest: 0.8 }, mountainPoints: 1 }).terrain).toBe("forest");
    expect(classify({ coverage: { forest: 0.8 }, mountainPoints: 2 }).terrain).toBe("mountains");
    for (const built of ["residential", "industrial"]) {
      expect(classify({ coverage: { [built]: 0.8 }, mountainPoints: 10 }).terrain, built).toBe(built);
    }
  });

  it("lets peaks raise unmapped land into mountains before a nearby village claims it", () => {
    expect(classify({ mountainPoints: 3, placeDistances: { village: 50 } })).toMatchObject({
      terrain: "mountains",
      reason: "mountains",
    });
  });

  it("joins unmapped land to a settlement only within its radius, and never mapped land", () => {
    expect(classify({ placeDistances: { hamlet: 150 } }).reason).toBe("settlement");
    expect(classify({ placeDistances: { hamlet: 151 } }).reason).toBe("fallback");
    expect(classify({ coverage: { forest: 0.8 }, placeDistances: { village: 10 } })).toMatchObject({
      terrain: "forest",
      reason: "dominant",
    });
  });

  it("is deterministic and does not change its input", () => {
    const measurement: CellMeasurement = {
      coverage: { forest: 0.3, meadow: 0.3 },
      mountainPoints: 1,
      placeDistances: { town: 700 },
    };
    const before = structuredClone(measurement);
    const first = classifyTerrain(measurement, config);
    expect(classifyTerrain(measurement, config)).toEqual(first);
    expect(measurement).toEqual(before);
    expect(first).toEqual({ terrain: "forest", dominant: "forest", reason: "dominant" });
  });
});
