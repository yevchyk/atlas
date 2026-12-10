import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type CardsConfig, type ContentBundle, type Creature, cardsConfigSchema, validateContent } from "@atlas/shared";

const contentDir = fileURLToPath(new URL("../../../content/", import.meta.url));
const assetsDir = fileURLToPath(new URL("../../../assets/", import.meta.url));
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

export interface LoadedContent extends ContentBundle {
  cards: CardsConfig;
  creatureById: Map<string, Creature>;
}

let cached: LoadedContent | undefined;

/**
 * All game content, validated once per process. Throws with every problem listed if the content is broken:
 * the server must not start on content that the tests would reject.
 */
export function loadContent(): LoadedContent {
  if (cached) return cached;
  const creatureFiles = readdirSync(`${contentDir}creatures`).filter((f) => f.endsWith(".json"));
  const result = validateContent({
    resources: readJson(`${contentDir}resources.json`),
    abilities: readJson(`${contentDir}abilities.json`),
    factions: readJson(`${contentDir}factions.json`),
    buildings: readJson(`${contentDir}buildings.json`),
    creatures: creatureFiles.map((f) => readJson(`${contentDir}creatures/${f}`)),
    manifest: readJson(`${assetsDir}manifest.json`),
  });
  if (!result.bundle) throw new Error(`content is invalid:\n${result.errors.join("\n")}`);
  const cards = cardsConfigSchema.parse(readJson(`${contentDir}cards.json`));
  const creatureById = new Map(result.bundle.creatures.map((c) => [c.id, c]));
  for (const { creature } of [...cards.starter, ...cards.starterFormation]) {
    if (!creatureById.has(creature)) throw new Error(`cards.json: unknown creature "${creature}"`);
  }
  cached = { ...result.bundle, cards, creatureById };
  return cached;
}
