import {
  type Ability,
  type AssetManifest,
  abilitySchema,
  assetManifestSchema,
  type Building,
  buildingSchema,
  type Creature,
  creatureCost,
  creatureSchema,
  type Faction,
  factionSchema,
  type Resource,
  rarityBudget,
  resourceSchema,
} from "./schemas";

export interface RawContent {
  resources: unknown;
  abilities: unknown;
  factions: unknown;
  buildings: unknown;
  creatures: unknown[];
  manifest: unknown;
}

export interface ContentBundle {
  resources: Resource[];
  abilities: Ability[];
  factions: Faction[];
  buildings: Building[];
  creatures: Creature[];
  manifest: AssetManifest;
}

export interface ValidationResult {
  bundle?: ContentBundle;
  errors: string[];
}

function parseList<T>(label: string, data: unknown, parse: (item: unknown) => T, errors: string[]): T[] {
  if (!Array.isArray(data)) {
    errors.push(`${label}: expected an array`);
    return [];
  }
  const out: T[] = [];
  data.forEach((item, index) => {
    try {
      out.push(parse(item));
    } catch (error) {
      errors.push(`${label}[${index}]: ${(error as Error).message}`);
    }
  });
  return out;
}

function duplicates(ids: string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) dup.add(id);
    seen.add(id);
  }
  return [...dup];
}

/** Validates all game content and the cross references between files. Pure: no file access. */
export function validateContent(raw: RawContent): ValidationResult {
  const errors: string[] = [];

  const resources = parseList("resources", raw.resources, (x) => resourceSchema.parse(x), errors);
  const abilities = parseList("abilities", raw.abilities, (x) => abilitySchema.parse(x), errors);
  const factions = parseList("factions", raw.factions, (x) => factionSchema.parse(x), errors);
  const buildings = parseList("buildings", raw.buildings, (x) => buildingSchema.parse(x), errors);
  const creatures = parseList("creatures", raw.creatures, (x) => creatureSchema.parse(x), errors);

  let manifest: AssetManifest = { assets: [] };
  try {
    manifest = assetManifestSchema.parse(raw.manifest);
  } catch (error) {
    errors.push(`manifest: ${(error as Error).message}`);
  }

  const groups: Array<[string, string[]]> = [
    ["resources", resources.map((r) => r.id)],
    ["abilities", abilities.map((a) => a.id)],
    ["factions", factions.map((f) => f.id)],
    ["buildings", buildings.map((b) => b.id)],
    ["creatures", creatures.map((c) => c.id)],
    ["manifest", manifest.assets.map((a) => a.id)],
  ];
  for (const [label, ids] of groups) {
    for (const id of duplicates(ids)) errors.push(`${label}: duplicate id "${id}"`);
  }

  const abilityById = new Map(abilities.map((a) => [a.id, a]));
  const factionIds = new Set(factions.map((f) => f.id));
  const assetIds = new Set(manifest.assets.map((a) => a.id));
  const creatureIds = new Set(creatures.map((c) => c.id));

  for (const resource of resources) {
    if (!assetIds.has(resource.icon))
      errors.push(`resource "${resource.id}": icon "${resource.icon}" missing from manifest`);
  }
  for (const ability of abilities) {
    if (!assetIds.has(ability.icon))
      errors.push(`ability "${ability.id}": icon "${ability.icon}" missing from manifest`);
  }
  const buildingById = new Map(buildings.map((b) => [b.id, b]));
  for (const building of buildings) {
    if (building.faction && !factionIds.has(building.faction)) {
      errors.push(`building "${building.id}": unknown faction "${building.faction}"`);
    }
    building.levels.forEach((level, index) => {
      for (const [id, needed] of Object.entries(level.requires)) {
        const other = buildingById.get(id);
        const where = `building "${building.id}" level ${index + 1}`;
        if (!other) errors.push(`${where}: requires unknown building "${id}"`);
        else if (id === building.id) errors.push(`${where}: requires itself`);
        else if (needed > other.levels.length)
          errors.push(`${where}: requires "${id}" level ${needed} it never reaches`);
        else if (other.faction && other.faction !== building.faction) {
          errors.push(`${where}: requires "${id}" of another faction`);
        }
      }
    });
    for (const id of building.unlocks) {
      if (!creatureIds.has(id)) errors.push(`building "${building.id}": unlocks unknown creature "${id}"`);
    }
  }
  const cycle = requirementCycle(buildings);
  if (cycle) errors.push(`buildings require each other in a circle: ${cycle.join(" → ")}`);
  for (const creature of creatures) {
    if (!factionIds.has(creature.faction))
      errors.push(`creature "${creature.id}": unknown faction "${creature.faction}"`);
    for (const id of creature.abilities) {
      if (!abilityById.has(id)) errors.push(`creature "${creature.id}": unknown ability "${id}"`);
    }
    if (creature.heroAbility && !abilityById.has(creature.heroAbility)) {
      errors.push(`creature "${creature.id}": unknown hero ability "${creature.heroAbility}"`);
    }
    if (!assetIds.has(creature.art.portrait)) {
      errors.push(`creature "${creature.id}": portrait "${creature.art.portrait}" missing from manifest`);
    }
    const cost = creatureCost(creature, abilityById);
    const budget = rarityBudget[creature.rarity];
    if (cost > budget) {
      errors.push(`creature "${creature.id}": costs ${cost} points, ${creature.rarity} budget is ${budget}`);
    }
  }

  if (errors.length > 0) return { errors };
  return { bundle: { resources, abilities, factions, buildings, creatures, manifest }, errors };
}

/** A circle in building requirements (a → b → a), or null. A circle would make both unbuildable. */
export function requirementCycle(buildings: readonly Building[]): string[] | null {
  const needs = new Map(
    buildings.map((b) => [b.id, [...new Set(b.levels.flatMap((level) => Object.keys(level.requires)))]]),
  );
  const state = new Map<string, "visiting" | "done">();
  const path: string[] = [];
  const visit = (id: string): string[] | null => {
    if (state.get(id) === "done") return null;
    if (state.get(id) === "visiting") return [...path.slice(path.indexOf(id)), id];
    state.set(id, "visiting");
    path.push(id);
    for (const next of needs.get(id) ?? []) {
      const found = visit(next);
      if (found) return found;
    }
    path.pop();
    state.set(id, "done");
    return null;
  };
  for (const building of buildings) {
    const found = visit(building.id);
    if (found) return found;
  }
  return null;
}
