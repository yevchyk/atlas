import type { FieldContext } from "@atlas/battle/field";
import {
  type FieldMap,
  type FieldScenario,
  fieldMapSchema,
  fieldRulesSchema,
  fieldScenarioSchema,
  type ModelRecipe,
  modelRecipeSchema,
  type Terrain,
  type Troop,
  type TroopDwelling,
  type TroopWilds,
  troopDwellingListSchema,
  troopListSchema,
  troopWildsSchema,
} from "@atlas/shared";
import dwellingsJson from "../../../../content/battle/dwellings.json";
import rulesJson from "../../../../content/battle/field.json";
import troopsJson from "../../../../content/battle/troops.json";
import wildsJson from "../../../../content/battle/wilds.json";

const byId = <T extends { id: string }>(list: readonly T[]): Record<string, T> =>
  Object.fromEntries(list.map((x) => [x.id, x]));

const recipeFiles = import.meta.glob("../../../../content/models/*.json", { eager: true, import: "default" });
const scenarioFiles = import.meta.glob("../../../../content/battle/scenarios/*.json", {
  eager: true,
  import: "default",
});
const mapFiles = import.meta.glob("../../../../content/battle/fields/*.json", { import: "default" });
const portraitFiles = import.meta.glob("./art/cards/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
}) as Record<string, string>;

export const rules = fieldRulesSchema.parse(rulesJson);
export const troopList: Troop[] = troopListSchema.parse(troopsJson);
export const dwellings: TroopDwelling[] = troopDwellingListSchema.parse(dwellingsJson);
export const wilds: TroopWilds = troopWildsSchema.parse(wildsJson);
export const recipeList: ModelRecipe[] = Object.values(recipeFiles).map((r) => modelRecipeSchema.parse(r));
export const recipes = byId(recipeList);
export const scenarios: FieldScenario[] = Object.values(scenarioFiles)
  .map((s) => fieldScenarioSchema.parse(s))
  .sort((a, b) => a.id.localeCompare(b.id));

/** Fields are big, so they are loaded when a battle needs them. */
export async function loadMap(id: string): Promise<FieldMap> {
  const load = Object.entries(mapFiles).find(([path]) => path.endsWith(`/${id}.json`))?.[1];
  if (!load) throw new Error(`no field "${id}"`);
  return fieldMapSchema.parse(await load());
}

/** A flock melts into a dark spot on a small card: one bird in front reads better. */
const portraitNames: Record<string, string> = { kruky: "kruky-alt" };
export function portraitOf(id: string): string | null {
  const name = portraitNames[id] ?? id;
  return Object.entries(portraitFiles).find(([path]) => path.endsWith(`/${name}.webp`))?.[1] ?? null;
}

/** A fighter made in the forge: a recipe and the troop whose strength it takes. */
export interface OwnFighter {
  recipe: ModelRecipe;
  base: string;
  /** A small picture of the figure, data url. */
  portrait?: string;
  /** A painted texture over the figure, data url. */
  skin?: string;
  /** Where players get it. */
  source?: { kind: "map"; terrain: Terrain[] } | { kind: "building"; dwelling: string; perDay: number };
}

const storageKey = "atlas.forge.fighters";

export function loadFighters(): OwnFighter[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((x: OwnFighter) => {
      const recipe = modelRecipeSchema.safeParse(x?.recipe);
      if (!recipe.success || !troopList.some((t) => t.id === x.base)) return [];
      return [{ ...x, recipe: recipe.data }];
    });
  } catch {
    return [];
  }
}

/** Returns false when the browser has no room or no storage at all. */
export function saveFighters(list: readonly OwnFighter[]): boolean {
  try {
    localStorage.setItem(storageKey, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/** Buildings and places on the map together with the fighters an admin has made on this device. */
export function sources(own: readonly OwnFighter[]): { dwellings: TroopDwelling[]; wilds: TroopWilds } {
  const byTerrain = { ...wilds.byTerrain };
  let houses = dwellings;
  for (const { recipe, source, base } of own) {
    if (source?.kind === "building") {
      const { dwelling, perDay } = source;
      houses = houses.map((d) => {
        const levels = d.fighters[0]?.perDay.length ?? 1;
        const rates = Array.from({ length: levels }, (_, i) => Math.round(perDay * (1 + i * 0.5)));
        return d.id === dwelling ? { ...d, fighters: [...d.fighters, { troop: recipe.id, perDay: rates }] } : d;
      });
    } else if (source) {
      const most = Math.max(1, Math.round((troopList.find((t) => t.id === base)?.count ?? 8) * 0.4));
      for (const t of source.terrain) {
        byTerrain[t] = [{ troop: recipe.id, weight: 3, joins: [Math.ceil(most / 2), most] }, ...(byTerrain[t] ?? [])];
      }
    }
  }
  return { dwellings: houses, wilds: { ...wilds, byTerrain } };
}

export interface Roster {
  troops: Record<string, Troop>;
  recipes: Record<string, ModelRecipe>;
  portraits: Record<string, string>;
  skins: Record<string, string>;
  context: FieldContext;
}

/** All troops of the game plus the fighters made on this phone; `more` are not saved yet. */
export function roster(more: readonly OwnFighter[] = []): Roster {
  const own = [...loadFighters().filter((f) => more.every((m) => m.recipe.id !== f.recipe.id)), ...more];
  const troops = byId(troopList);
  const models = { ...recipes };
  const portraits: Record<string, string> = {};
  const skins: Record<string, string> = {};
  for (const t of troopList) {
    const url = portraitOf(t.id);
    if (url) portraits[t.id] = url;
  }
  for (const f of own) {
    const base = troops[f.base] as Troop;
    models[f.recipe.id] = f.recipe;
    troops[f.recipe.id] = { ...base, id: f.recipe.id, name: f.recipe.name, model: f.recipe.id };
    if (f.portrait) portraits[f.recipe.id] = f.portrait;
    if (f.skin) skins[f.recipe.id] = f.skin;
  }
  return { troops, recipes: models, portraits, skins, context: { rules, troops } };
}
