import { z } from "zod";

/**
 * Content is data, not code. Every creature, ability, building and resource
 * lives in /content as JSON and must pass these schemas (see content.test.ts).
 * Balance numbers here are placeholders until the balance pass in phase 2.
 */

export const idSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "ids are kebab-case: lowercase letters, digits and dashes");

export const resourceIds = ["gold", "wood", "ore", "mercury", "sulfur", "crystal", "gems"] as const;
export const resourceIdSchema = z.enum(resourceIds);
export type ResourceId = z.infer<typeof resourceIdSchema>;

/** Terrain kinds of world cells. Must match the kinds in content/world/terrain.json (checked by a test). */
export const terrainIds = ["forest", "water", "meadow", "mountains", "residential", "industrial", "center"] as const;
export const terrainSchema = z.enum(terrainIds);
export type Terrain = z.infer<typeof terrainSchema>;

export const factionKinds = ["magic", "tech", "hybrid"] as const;
export const elementIds = ["fire", "water", "earth", "air", "electro", "ice"] as const;
export const roleIds = ["tank", "melee", "ranged", "mage", "healer", "support"] as const;
export const rarityIds = ["common", "rare", "epic", "legendary"] as const;
export const attackKinds = ["melee", "ranged", "magic-area", "piercing", "assassin"] as const;

export type Rarity = (typeof rarityIds)[number];

/** Total point budget a creature may spend on stats + abilities, by rarity. */
export const rarityBudget: Record<Rarity, number> = {
  common: 20,
  rare: 26,
  epic: 32,
  legendary: 40,
};

export const resourceSchema = z.object({
  id: resourceIdSchema,
  name: z.string().min(1),
  tier: z.enum(["base", "rare"]),
  bonusTerrain: z.array(terrainSchema),
  icon: idSchema,
  /** What it is spent on and where it comes from, for the player. */
  uses: z.string().min(1),
  found: z.string().min(1),
});
export type Resource = z.infer<typeof resourceSchema>;

/** Battle statuses abilities can apply. The battle engine's rules give each one its behaviour. */
export const statusKindIds = ["poison", "burn", "stun", "shield", "rage", "armor", "turret", "inspire"] as const;
export type StatusKindId = (typeof statusKindIds)[number];

/**
 * What an ability does, as data: the battle engine executes this, never the ability's id.
 * `power` × scale: "flat" as is, "perCreature" × creatures alive in the stack, "perStartingCreature" × the
 * stack's starting size (for abilities that fire on death).
 */
export const abilityEffectSchema = z
  .object({
    target: z.enum([
      "self",
      "neighbors",
      "allies",
      "ally-most-wounded",
      "enemies",
      "enemies-front-row",
      "enemy-random",
    ]),
    action: z.enum(["status", "damage", "heal"]),
    status: z.enum(statusKindIds).optional(),
    /** Turns the status lasts. */
    turns: z.number().int().min(1).max(50).optional(),
    power: z.number().min(0).max(1000),
    scale: z.enum(["flat", "perCreature", "perStartingCreature"]),
    /** Actives only: energy (one per own turn) needed to use it. */
    energy: z.number().int().min(1).max(20).optional(),
  })
  .refine((e) => e.action !== "status" || (e.status !== undefined && e.turns !== undefined), {
    message: "a status effect needs status and turns",
  })
  .refine((e) => e.action === "status" || e.status === undefined, { message: "only status effects name a status" });
export type AbilityEffect = z.infer<typeof abilityEffectSchema>;

export const abilitySchema = z
  .object({
    id: idSchema,
    name: z.string().min(1),
    description: z.string().min(1),
    kind: z.enum(["passive", "active"]),
    /** For passives: when it fires. Actives use "energy". */
    trigger: z.enum(["battle-start", "on-death", "ally-hit", "on-hit", "energy"]),
    cost: z.number().int().min(1).max(20),
    icon: idSchema,
    effect: abilityEffectSchema,
  })
  .refine((a) => (a.kind === "active") === (a.trigger === "energy"), {
    message: "actives use the energy trigger, passives one of the others",
  })
  .refine((a) => (a.kind === "active") === (a.effect.energy !== undefined), {
    message: "actives need effect.energy; passives must not have it",
  });
export type Ability = z.infer<typeof abilitySchema>;

export const factionSchema = z.object({
  id: idSchema,
  name: z.string().min(1),
  kind: z.enum(factionKinds),
  description: z.string().min(1),
});
export type Faction = z.infer<typeof factionSchema>;

export const creatureStatsSchema = z.object({
  hp: z.number().int().min(10).max(200).multipleOf(10),
  attack: z.number().int().min(0).max(20),
  defense: z.number().int().min(0).max(20),
  speed: z.number().int().min(1).max(10),
});
export type CreatureStats = z.infer<typeof creatureStatsSchema>;

export const creatureSchema = z.object({
  id: idSchema,
  name: z.string().min(1),
  lore: z.string().min(1),
  faction: idSchema,
  element: z.enum(elementIds),
  role: z.enum(roleIds),
  attack: z.enum(attackKinds),
  rarity: z.enum(rarityIds),
  stats: creatureStatsSchema,
  abilities: z.array(idSchema).max(3),
  heroAbility: idSchema.optional(),
  /** Asset manifest ids for this creature's art. */
  art: z.object({
    portrait: idSchema,
  }),
  source: z.enum(["atlas", "wesnoth", "community"]),
  author: z.string().min(1),
});
export type Creature = z.infer<typeof creatureSchema>;

/** One level of a building: what it costs, how long it takes, what must stand first. */
export const buildingLevelSchema = z.object({
  cost: z.record(resourceIdSchema, z.number().int().min(0)),
  /** Build time in minutes (game time). 0 = done at once. */
  minutes: z
    .number()
    .int()
    .min(0)
    .max(60 * 24 * 14),
  /** Other buildings and the level each must have reached before this level can start. */
  requires: z.record(idSchema, z.number().int().min(1)).default({}),
  /** Resources per day this level brings into the castle's storage (issue C3). */
  income: z.record(resourceIdSchema, z.number().min(0)).default({}),
  /** The castle's storage cap per resource at this level; the biggest cap among the buildings counts. */
  storage: z.record(resourceIdSchema, z.number().int().min(0)).default({}),
  /** Cards of each creature the building unlocks that become available to recruit per week (issue C4). */
  recruits: z.number().int().min(0).default(0),
  /** Wounded creatures per hour per card this level heals on top of the base rate (issue C5). */
  healing: z.number().min(0).default(0),
  /** Of a hundred who fall in a battle so many more come back. */
  rescued: z.number().int().min(0).max(100).default(0),
  /** Share of a resource's value the castle's market pays when exchanging (issue C6); the best counts. */
  exchangeRate: z.number().min(0).max(1).default(0),
});
export type BuildingLevel = z.infer<typeof buildingLevelSchema>;

export const buildingSchema = z.object({
  id: idSchema,
  name: z.string().min(1),
  description: z.string().min(1),
  /** Only castles of this faction can build it; without it every castle can. */
  faction: idSchema.optional(),
  /** Index 0 = level 1. */
  levels: z.array(buildingLevelSchema).min(1).max(10),
  /** Creatures this building lets the castle recruit. */
  unlocks: z.array(idSchema).default([]),
});
export type Building = z.infer<typeof buildingSchema>;

export const assetEntrySchema = z.object({
  id: idSchema,
  path: z.string().min(1),
  kind: z.enum(["portrait", "card", "sprite", "animation", "icon", "map-texture", "map-style"]),
  source: z.enum(["atlas", "wesnoth", "game-icons", "kenney", "community"]),
  author: z.string().min(1),
  license: z.string().min(1),
  /** True for temporary art that must be replaced before release. */
  placeholder: z.boolean().default(false),
});
export type AssetEntry = z.infer<typeof assetEntrySchema>;

export const assetManifestSchema = z.object({
  assets: z.array(assetEntrySchema),
});
export type AssetManifest = z.infer<typeof assetManifestSchema>;

/** Point cost of a creature: one point per 10 hp, per attack, defense and speed point, plus ability costs. */
export function creatureCost(creature: Creature, abilities: ReadonlyMap<string, Ability>): number {
  const { hp, attack, defense, speed } = creature.stats;
  const statCost = hp / 10 + attack + defense + speed;
  const abilityCost = creature.abilities.reduce((sum, id) => sum + (abilities.get(id)?.cost ?? 0), 0);
  return statCost + abilityCost;
}
