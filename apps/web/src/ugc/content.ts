import { type Ability, abilitySchema, type Faction, factionSchema, type UgcRules, ugcRulesSchema } from "@atlas/shared";
import abilitiesJson from "../../../../content/abilities.json";
import factionsJson from "../../../../content/factions.json";
import rulesJson from "../../../../content/ugc/rules.json";

/** Content the card builder needs, bundled with the web app (the server checks the same rules again). */
export const ugcRules: UgcRules = ugcRulesSchema.parse(rulesJson);
export const abilityList: Ability[] = abilitiesJson.map((a) => abilitySchema.parse(a));
export const abilityById = new Map(abilityList.map((a) => [a.id, a]));
export const factionList: Faction[] = factionsJson.map((f) => factionSchema.parse(f));
export const factionIds = new Set(factionList.map((f) => f.id));
export const draftContext = { abilities: abilityById, factionIds, rules: ugcRules };

export const elementNames: Record<string, string> = {
  fire: "вогонь",
  water: "вода",
  earth: "земля",
  air: "повітря",
  electro: "електрика",
  ice: "лід",
};

export const roleNames: Record<string, string> = {
  tank: "танк",
  melee: "боєць",
  ranged: "стрілець",
  mage: "маг",
  healer: "цілитель",
  support: "підтримка",
};

export const attackNames: Record<string, string> = {
  melee: "ближня",
  ranged: "дальня",
  "magic-area": "магія по ряду",
  piercing: "пробивна",
  assassin: "вбивця",
};

export const rarityNames: Record<string, string> = {
  common: "звичайна",
  rare: "рідкісна",
  epic: "епічна",
  legendary: "легендарна",
};
