import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type RawContent, validateContent } from "./validate";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const contentDir = join(repoRoot, "content");

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function loadRawContent(): RawContent {
  const creatureDir = join(contentDir, "creatures");
  return {
    resources: readJson(join(contentDir, "resources.json")),
    abilities: readJson(join(contentDir, "abilities.json")),
    factions: readJson(join(contentDir, "factions.json")),
    buildings: readJson(join(contentDir, "buildings.json")),
    creatures: readdirSync(creatureDir)
      .filter((file) => file.endsWith(".json"))
      .map((file) => readJson(join(creatureDir, file))),
    manifest: readJson(join(repoRoot, "assets", "manifest.json")),
  };
}

describe("game content in /content", () => {
  const raw = loadRawContent();
  const result = validateContent(raw);

  it("passes schemas, cross references and point budgets", () => {
    expect(result.errors).toEqual([]);
  });

  it("names each creature file after its id", () => {
    const creatureDir = join(contentDir, "creatures");
    for (const file of readdirSync(creatureDir).filter((f) => f.endsWith(".json"))) {
      const creature = readJson(join(creatureDir, file)) as { id: string };
      expect(file).toBe(`${creature.id}.json`);
    }
  });

  it("spends every resource on something: nothing is gathered for no reason", () => {
    const spent = new Set<string>();
    const look = (node: unknown, price: boolean): void => {
      if (typeof node !== "object" || node === null) return;
      for (const [key, value] of Object.entries(node)) {
        if (price && typeof value === "number") spent.add(key);
        look(value, price || key.startsWith("cost"));
      }
    };
    for (const file of ["buildings.json", "castle/rules.json", "battle/fort.json"])
      look(readJson(join(contentDir, file)), false);
    expect((result.bundle?.resources ?? []).map((r) => r.id).filter((id) => !spent.has(id))).toEqual([]);
  });

  it("points every manifest entry at a file that exists", () => {
    const missing = (result.bundle?.manifest.assets ?? []).filter((asset) => !existsSync(join(repoRoot, asset.path)));
    expect(missing.map((a) => a.path)).toEqual([]);
  });
});

describe("validateContent", () => {
  const base = loadRawContent();

  it("rejects a creature over its rarity budget", () => {
    const creatures = structuredClone(base.creatures) as Array<{ stats: { attack: number } }>;
    const first = creatures[0];
    if (!first) throw new Error("expected at least one creature");
    first.stats.attack = 20;
    const result = validateContent({ ...base, creatures });
    expect(result.errors.some((e) => e.includes("budget"))).toBe(true);
  });

  it("rejects a reference to an unknown ability", () => {
    const creatures = structuredClone(base.creatures) as Array<{ abilities: string[] }>;
    const first = creatures[0];
    if (!first) throw new Error("expected at least one creature");
    first.abilities = ["does-not-exist"];
    const result = validateContent({ ...base, creatures });
    expect(result.errors.some((e) => e.includes("unknown ability"))).toBe(true);
  });

  type RawBuilding = { id: string; faction?: string; levels: Array<{ requires?: Record<string, number> }> };
  const withBuildings = (change: (buildings: RawBuilding[]) => void) => {
    const buildings = structuredClone(base.buildings) as RawBuilding[];
    change(buildings);
    return validateContent({ ...base, buildings }).errors;
  };
  const building = (buildings: RawBuilding[], id: string) => {
    const found = buildings.find((b) => b.id === id);
    if (!found) throw new Error(`expected building ${id}`);
    return found;
  };

  it("rejects building requirements that cannot be met", () => {
    expect(
      withBuildings((b) => {
        (building(b, "storage").levels[0] as { requires?: Record<string, number> }).requires = { nowhere: 1 };
      }).some((e) => e.includes('unknown building "nowhere"')),
    ).toBe(true);
    expect(
      withBuildings((b) => {
        (building(b, "storage").levels[0] as { requires?: Record<string, number> }).requires = { "town-hall": 9 };
      }).some((e) => e.includes("never reaches")),
    ).toBe(true);
    expect(
      withBuildings((b) => {
        (building(b, "storage").levels[0] as { requires?: Record<string, number> }).requires = {
          "grove-dwelling-1": 1,
        };
      }).some((e) => e.includes("another faction")),
    ).toBe(true);
    expect(
      withBuildings((b) => {
        building(b, "storage").faction = "no-such-faction";
      }).some((e) => e.includes("unknown faction")),
    ).toBe(true);
  });

  it("rejects buildings that require each other in a circle", () => {
    const errors = withBuildings((b) => {
      (building(b, "storage").levels[0] as { requires?: Record<string, number> }).requires = { market: 1 };
      (building(b, "market").levels[0] as { requires?: Record<string, number> }).requires = { storage: 1 };
    });
    expect(errors.some((e) => e.includes("circle"))).toBe(true);
  });

  it("rejects art that is missing from the manifest", () => {
    const manifest = { assets: [] };
    const result = validateContent({ ...base, manifest });
    expect(result.errors.some((e) => e.includes("missing from manifest"))).toBe(true);
  });
});

describe("map style in assets/map/style.json", () => {
  const style = readJson(join(repoRoot, "assets", "map", "style.json")) as {
    version: number;
    sources: Record<string, { attribution?: string }>;
    layers: Array<{ id: string; source?: string }>;
  };

  it("is a MapLibre style v8 with OpenStreetMap attribution", () => {
    expect(style.version).toBe(8);
    const attributions = Object.values(style.sources).map((s) => s.attribution ?? "");
    expect(attributions.some((a) => a.includes("OpenStreetMap"))).toBe(true);
  });

  it("has unique layer ids that reference existing sources", () => {
    const ids = style.layers.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const layer of style.layers) {
      if (layer.source) expect(Object.keys(style.sources)).toContain(layer.source);
    }
  });
});
