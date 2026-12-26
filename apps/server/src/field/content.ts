import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { castleGround } from "@atlas/battle/field";
import {
  type Campaign,
  campaignSchema,
  type DuelRules,
  duelRulesSchema,
  type EstateRules,
  estateRulesSchema,
  type FieldMap,
  type FieldRules,
  type FieldScenario,
  type FortRules,
  fieldMapSchema,
  fieldRulesSchema,
  fieldScenarioSchema,
  fortRulesSchema,
  type NightRules,
  nightRulesSchema,
  type SlotRules,
  slotRulesSchema,
  type Troop,
  type TroopDwelling,
  type TroopSources,
  type TroopWilds,
  troopDwellingListSchema,
  troopListSchema,
  troopWildsSchema,
  type VeteranRules,
  veteranRulesSchema,
} from "@atlas/shared";

const dir = fileURLToPath(new URL("../../../../content/battle/", import.meta.url));
const read = (path: string): unknown => JSON.parse(readFileSync(`${dir}${path}`, "utf8"));
const names = (folder: string) =>
  readdirSync(`${dir}${folder}`)
    .filter((f) => f.endsWith(".json"))
    .sort();

export interface FieldContent extends TroopSources {
  rules: FieldRules;
  campaign: Campaign;
  veterans: VeteranRules;
  fort: FortRules;
  slots: SlotRules;
  estate: EstateRules;
  night: NightRules;
  duel: DuelRules;
  scenarios: Map<string, FieldScenario>;
  /** The lesson every player starts with; played on the phone. */
  first: FieldScenario;
  maps: Map<string, FieldMap>;
}

let cached: FieldContent | undefined;

/** Everything about the big battles in content/battle, validated once per process. */
export function loadFieldContent(): FieldContent {
  if (cached) return cached;
  const troops: Record<string, Troop> = Object.fromEntries(
    troopListSchema.parse(read("troops.json")).map((t) => [t.id, t]),
  );
  const dwellings: TroopDwelling[] = troopDwellingListSchema.parse(read("dwellings.json"));
  const wilds: TroopWilds = troopWildsSchema.parse(read("wilds.json"));
  const campaign = campaignSchema.parse(read("campaign.json"));
  const fort = fortRulesSchema.parse(read("fort.json"));
  const slots = slotRulesSchema.parse(read("slots.json"));
  const estate = estateRulesSchema.parse(read("estate.json"));
  const night = nightRulesSchema.parse(read("night.json"));
  const duel = duelRulesSchema.parse(read("duel.json"));
  for (const { id, troops: crowd } of night.hordes) {
    for (const troop of crowd) if (!troops[troop]) throw new Error(`night.json: ${id}: no troop "${troop}"`);
  }
  for (const { id, fighters, master } of dwellings) {
    for (const { troop } of [...fighters, ...(master ? [master] : [])]) {
      if (!troops[troop]) throw new Error(`dwellings.json: ${id}: no troop "${troop}"`);
    }
  }
  const veterans = veteranRulesSchema.parse(read("veterans.json"));
  const scenarios = new Map(
    names("scenarios").map((f) => {
      const s = fieldScenarioSchema.parse(read(`scenarios/${f}`));
      return [s.id, s] as const;
    }),
  );
  const first = fieldScenarioSchema.parse(read("first.json"));
  const maps = new Map(
    names("fields").map((f) => {
      const m = fieldMapSchema.parse(read(`fields/${f}`));
      return [m.id, m] as const;
    }),
  );
  for (const s of scenarios.values()) if (!maps.has(s.map)) throw new Error(`scenario ${s.id}: no field "${s.map}"`);
  for (const [nation, army] of Object.entries(campaign.starter)) {
    for (const id of Object.keys(army)) {
      if (!troops[id]) throw new Error(`campaign.json: ${nation} starts with an unknown troop "${id}"`);
    }
  }
  const models = new Set(
    readdirSync(fileURLToPath(new URL("../../../../content/models/", import.meta.url))).map((f) =>
      f.replace(/\.json$/, ""),
    ),
  );
  const { captains, cards } = campaign.leaders;
  const { castellans, militia } = fort.garrison;
  const figures = [captains, campaign.lair.bosses, castellans, cards].flatMap((f) => Object.values(f));
  const fighting = [...scenarios.values()].flatMap((s) =>
    [...s.attacker.squads, ...s.defender.squads].flatMap((q) => (q.hero ? [q.hero] : [])),
  );
  for (const id of Object.values(militia).flat()) if (!troops[id]) throw new Error(`fort.json: no troop "${id}"`);
  const rules = fieldRulesSchema.parse(read("field.json"));
  for (const { model, gift } of [...figures, ...fighting]) {
    if (!models.has(model)) throw new Error(`leaders: no 3D figure "${model}"`);
    if (gift !== undefined && !rules.gifts[gift]) throw new Error(`leaders: no gift "${gift}"`);
  }
  for (const id of Object.values(campaign.lair.spareFields)) {
    if (!maps.has(id)) throw new Error(`campaign.json: no field "${id}"`);
  }
  const far = maps.get(duel.field);
  if (!far || !castleGround(far, { x: far.size / 2, y: far.size / 2 }, fort)) {
    throw new Error(`duel.json: no field "${duel.field}" with room for a castle`);
  }
  cached = {
    rules,
    troops,
    dwellings,
    wilds,
    campaign,
    veterans,
    fort,
    slots,
    estate,
    night,
    duel,
    scenarios,
    first,
    maps,
  };
  return cached;
}
