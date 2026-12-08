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

  it("rejects art that is missing from the manifest", () => {
    const manifest = { assets: [] };
    const result = validateContent({ ...base, manifest });
    expect(result.errors.some((e) => e.includes("missing from manifest"))).toBe(true);
  });
});
