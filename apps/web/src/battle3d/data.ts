import type { FieldContext } from "@atlas/battle/field";
import {
  campaignSchema,
  estateRulesSchema,
  type FieldMap,
  type FieldScenario,
  type ForgedFighter,
  fieldMapSchema,
  fieldRulesSchema,
  fieldScenarioSchema,
  fortRulesSchema,
  type ModelRecipe,
  modelRecipeSchema,
  nightRulesSchema,
  type ResourceId,
  slotRulesSchema,
  type Troop,
  type TroopDwelling,
  type TroopSources,
  type TroopWilds,
  troopDwellingListSchema,
  troopListSchema,
  troopWildsSchema,
  veteranRulesSchema,
  withForged,
} from "@atlas/shared";
import campaignJson from "../../../../content/battle/campaign.json";
import dwellingsJson from "../../../../content/battle/dwellings.json";
import estateJson from "../../../../content/battle/estate.json";
import rulesJson from "../../../../content/battle/field.json";
import firstJson from "../../../../content/battle/first.json";
import fortJson from "../../../../content/battle/fort.json";
import nightJson from "../../../../content/battle/night.json";
import slotsJson from "../../../../content/battle/slots.json";
import troopsJson from "../../../../content/battle/troops.json";
import veteransJson from "../../../../content/battle/veterans.json";
import wildsJson from "../../../../content/battle/wilds.json";
import { portraitOf } from "./portraits";

export { portraitOf };

const byId = <T extends { id: string }>(list: readonly T[]): Record<string, T> =>
  Object.fromEntries(list.map((x) => [x.id, x]));

const recipeFiles = import.meta.glob("../../../../content/models/*.json", { eager: true, import: "default" });
const scenarioFiles = import.meta.glob("../../../../content/battle/scenarios/*.json", {
  eager: true,
  import: "default",
});
const mapFiles = import.meta.glob("../../../../content/battle/fields/*.json", { import: "default" });
export const rules = fieldRulesSchema.parse(rulesJson);
export const fortRules = fortRulesSchema.parse(fortJson);
export const nightRules = nightRulesSchema.parse(nightJson);
/** Who leads whom, and what they can do. */
export const leaderRules = campaignSchema.shape.leaders.parse(campaignJson.leaders);
/** What can be staked on a ready battle, and what such a battle usually pays. */
export const { stakes, rewards } = campaignSchema.pick({ stakes: true, rewards: true }).parse({
  stakes: campaignJson.stakes,
  rewards: campaignJson.rewards,
});
/** What the first victory over each kind of beast brings on top of the loot. */
const firstWin = campaignSchema.shape.firstWin.parse(campaignJson.firstWin);
export const firstPay = (kinds: number): Partial<Record<ResourceId, number>> =>
  Object.fromEntries(Object.entries(firstWin).map(([id, n]) => [id, (n ?? 0) * kinds]));
export const veterans = veteranRulesSchema.parse(veteransJson);
export const slotRules = slotRulesSchema.parse(slotsJson);
export const estateRules = estateRulesSchema.parse(estateJson);
export const troopList: Troop[] = troopListSchema.parse(troopsJson);
export const dwellings: TroopDwelling[] = troopDwellingListSchema.parse(dwellingsJson);
export const wilds: TroopWilds = troopWildsSchema.parse(wildsJson);
export const recipeList: ModelRecipe[] = Object.values(recipeFiles).map((r) => modelRecipeSchema.parse(r));
export const recipes = byId(recipeList);
export const scenarios: FieldScenario[] = Object.values(scenarioFiles)
  .map((s) => fieldScenarioSchema.parse(s))
  // One's own street comes first.
  .sort((a, b) => Number(b.home ?? false) - Number(a.home ?? false) || a.id.localeCompare(b.id));

/** The lesson every new player starts with; not in the list of ready battles. */
export const firstBattle: FieldScenario = fieldScenarioSchema.parse(firstJson);

/** Fields are big, so they are loaded when a battle needs them. */
export async function loadMap(id: string): Promise<FieldMap> {
  const load = Object.entries(mapFiles).find(([path]) => path.endsWith(`/${id}.json`))?.[1];
  if (!load) throw new Error(`no field "${id}"`);
  return fieldMapSchema.parse(await load());
}

/** A place everybody knows, with a field of its own. Streets around a player are cut out live and are nobody's business. */
export const famous = (map: Pick<FieldMap, "id">): boolean =>
  Object.keys(mapFiles).some((path) => path.endsWith(`/${map.id}.json`));

/** A fighter made in the forge: a recipe, the troop whose strength it takes, and where players get it. */
export type OwnFighter = ForgedFighter;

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

/** Buildings and places on the map together with the fighters an admin has made. */
export function sources(own: readonly OwnFighter[]): TroopSources {
  return withForged({ troops: byId(troopList), dwellings, wilds }, own);
}

export interface Roster {
  troops: Record<string, Troop>;
  recipes: Record<string, ModelRecipe>;
  portraits: Record<string, string>;
  skins: Record<string, string>;
  context: FieldContext;
}

/** All troops of the game plus those from the forge (`saved`: on this device or from the server); `more` are not saved yet. */
export function roster(more: readonly OwnFighter[] = [], saved: readonly OwnFighter[] = loadFighters()): Roster {
  const own = [...saved.filter((f) => more.every((m) => m.recipe.id !== f.recipe.id)), ...more];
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
