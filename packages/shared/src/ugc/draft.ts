import { z } from "zod";
import {
  type Ability,
  attackKinds,
  type Creature,
  creatureCost,
  creatureStatsSchema,
  elementIds,
  idSchema,
  type Rarity,
  rarityBudget,
  rarityIds,
  roleIds,
} from "../content/schemas";

/** Rules for player-made cards: content/ugc/rules.json. */
export const ugcRulesSchema = z.object({
  /** Legendary is kept for place spirits (phase 5): players create up to epic. */
  allowedRarities: z.array(z.enum(rarityIds)).min(1),
  text: z.object({
    nameMin: z.number().int().min(1),
    nameMax: z.number().int().min(1).max(80),
    loreMin: z.number().int().min(0),
    loreMax: z.number().int().min(1).max(2000),
  }),
  abilities: z.object({ min: z.number().int().min(0), max: z.number().int().min(1).max(3) }),
  /** Submissions a player may send in any 7 days (rolling window). */
  submissionsPerWeek: z.number().int().min(1),
  /** Drafts a player may keep at once, so nobody fills the database with them. */
  maxOpenDrafts: z.number().int().min(1),
  /** How approved player cards enter the world. */
  inGame: z.object({
    /** Lair weight of each player creature (content creatures have weights 1–3). */
    lairWeight: z.number().min(0),
    /** At most this share of a lair pool's weight goes to player creatures, however many there are. */
    lairMaxShare: z.number().min(0).max(0.9),
    /** Cards per week of each active player creature in a castle of its faction that has a working dwelling. */
    recruitPerWeek: z.number().min(0),
  }),
  /** Complaints: a card leaves new lairs and recruiting after this many players complain, until a moderator decides. */
  reports: z.object({ hideAfter: z.number().int().min(1), perDay: z.number().int().min(1) }),
  /** Drafts a player may start in 24 hours, withdrawn ones included, so start-and-withdraw has a bound too. */
  draftsPerDay: z.number().int().min(1),
  /** What the author agrees to when submitting. A new version means players agree again. */
  terms: z.object({ version: z.string().min(1), points: z.array(z.string().min(1)).min(1) }),
  art: z.object({
    maxBytes: z.number().int().min(1024),
    minSide: z.number().int().min(16),
    maxSide: z.number().int().min(16),
    /** Longer side / shorter side. 1 = only squares. */
    maxAspect: z.number().min(1),
    uploadsPerDay: z.number().int().min(1),
    /** All uploads a player may keep on the server, so the disk cannot be filled day after day. */
    maxStored: z.number().int().min(1),
  }),
});
export type UgcRules = z.infer<typeof ugcRulesSchema>;

/**
 * What a player fills in for a new creature. Same fields as a content creature, without what the game sets:
 * id, source and author (from the account) and the art id (from the upload).
 * Everything is optional while it is a draft; checkDraft says what is missing.
 */
export const creatureDraftSchema = z.object({
  name: z.string().max(200).optional(),
  lore: z.string().max(4000).optional(),
  faction: idSchema.optional(),
  element: z.enum(elementIds).optional(),
  role: z.enum(roleIds).optional(),
  attack: z.enum(attackKinds).optional(),
  rarity: z.enum(rarityIds).optional(),
  stats: z
    .object({
      hp: z.number().int().optional(),
      attack: z.number().int().optional(),
      defense: z.number().int().optional(),
      speed: z.number().int().optional(),
    })
    .optional(),
  abilities: z.array(idSchema).max(10).optional(),
  heroAbility: idSchema.optional(),
});
export type CreatureDraft = z.infer<typeof creatureDraftSchema>;

/** A finished draft: every field filled and valid. */
export type CompleteDraft = Omit<Creature, "id" | "source" | "author" | "art">;

export interface DraftProblem {
  /** The form field it belongs to, for showing the message next to it. */
  field: "name" | "lore" | "faction" | "element" | "role" | "attack" | "rarity" | "stats" | "abilities" | "heroAbility";
  message: string;
}

export interface DraftCheck {
  /** Points spent: stats + abilities. Counts what is filled so far. */
  cost: number;
  statCost: number;
  abilityCost: number;
  /** Budget of the chosen rarity, or null before a rarity is chosen. */
  budget: number | null;
  problems: DraftProblem[];
  /** Set when there are no problems. */
  complete: CompleteDraft | null;
}

export interface DraftContext {
  abilities: ReadonlyMap<string, Ability>;
  factionIds: ReadonlySet<string>;
  rules: UgcRules;
}

const rarityNames: Record<Rarity, string> = {
  common: "звичайна",
  rare: "рідкісна",
  epic: "епічна",
  legendary: "легендарна",
};

/** Checks a player's draft against the content and the rules. Messages are for the player, in Ukrainian. */
export function checkDraft(draft: CreatureDraft, { abilities, factionIds, rules }: DraftContext): DraftCheck {
  const problems: DraftProblem[] = [];
  const add = (field: DraftProblem["field"], message: string) => problems.push({ field, message });

  const name = draft.name?.trim() ?? "";
  if (name.length < rules.text.nameMin) add("name", "Дай істоті ім'я.");
  else if (name.length > rules.text.nameMax) add("name", `Ім'я задовге: до ${rules.text.nameMax} символів.`);

  const lore = draft.lore?.trim() ?? "";
  if (lore.length < rules.text.loreMin) add("lore", `Легенда закоротка: хоча б ${rules.text.loreMin} символів.`);
  else if (lore.length > rules.text.loreMax) add("lore", `Легенда задовга: до ${rules.text.loreMax} символів.`);

  if (!draft.faction) add("faction", "Вибери фракцію.");
  else if (!factionIds.has(draft.faction)) add("faction", "Такої фракції немає.");
  if (!draft.element) add("element", "Вибери стихію.");
  if (!draft.role) add("role", "Вибери роль.");
  if (!draft.attack) add("attack", "Вибери тип атаки.");

  if (!draft.rarity) add("rarity", "Вибери рідкісність.");
  else if (!rules.allowedRarities.includes(draft.rarity)) {
    add("rarity", `Гравці не створюють ${rarityNames[draft.rarity]} картки.`);
  }

  const stats = draft.stats ?? {};
  const statsResult = creatureStatsSchema.safeParse(stats);
  if (!statsResult.success) {
    add("stats", "Характеристики: HP 10–200 кратно 10, атака й захист 0–20, швидкість 1–10.");
  }
  const statCost = (stats.hp ?? 0) / 10 + (stats.attack ?? 0) + (stats.defense ?? 0) + (stats.speed ?? 0);

  const chosen = draft.abilities ?? [];
  const unknown = chosen.filter((id) => !abilities.has(id));
  if (unknown.length > 0) add("abilities", `Невідомі здібності: ${unknown.join(", ")}.`);
  if (new Set(chosen).size !== chosen.length) add("abilities", "Кожну здібність можна взяти лише раз.");
  if (chosen.length < rules.abilities.min || chosen.length > rules.abilities.max) {
    add("abilities", `Вибери від ${rules.abilities.min} до ${rules.abilities.max} здібностей.`);
  }
  if (draft.heroAbility && !abilities.has(draft.heroAbility)) add("heroAbility", "Такої геройської здібності немає.");

  const abilityCost = chosen.reduce((sum, id) => sum + (abilities.get(id)?.cost ?? 0), 0);
  const cost = statCost + abilityCost;
  const budget = draft.rarity ? rarityBudget[draft.rarity] : null;
  if (budget !== null && cost > budget) {
    add("stats", `Перевищено бюджет: ${cost} очок із ${budget}. Зменш характеристики чи прибери здібність.`);
  }

  if (problems.length > 0) return { cost, statCost, abilityCost, budget, problems, complete: null };
  const complete: CompleteDraft = {
    name,
    lore,
    faction: draft.faction as string,
    element: draft.element as CompleteDraft["element"],
    role: draft.role as CompleteDraft["role"],
    attack: draft.attack as CompleteDraft["attack"],
    rarity: draft.rarity as Rarity,
    stats: statsResult.data as CompleteDraft["stats"],
    abilities: chosen,
    ...(draft.heroAbility ? { heroAbility: draft.heroAbility } : {}),
  };
  return { cost, statCost, abilityCost, budget, problems, complete };
}

/** The same point count the content validator uses, for a finished draft. */
export const draftCost = (draft: CompleteDraft, abilities: ReadonlyMap<string, Ability>): number =>
  creatureCost({ ...draft, id: "draft", art: { portrait: "draft" }, source: "community", author: "draft" }, abilities);
