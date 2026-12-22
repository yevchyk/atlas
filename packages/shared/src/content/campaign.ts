import { z } from "zod";
import type { TroopDwelling, TroopWilds } from "./dwellings";
import { battleFormatIds, type Troop } from "./field";
import { modelRecipeSchema, nationSchema } from "./models";
import { idSchema, resourceIdSchema, terrainSchema } from "./schemas";

const percent = z.number().int().min(0).max(100);
const amounts = z.record(resourceIdSchema, z.number().int().min(0));
const army = z.record(idSchema, z.number().int().min(1));

/** Nations a player can belong to; the wild ones belong to nobody. */
export const playerNationSchema = nationSchema.exclude(["wild"]);
export type PlayerNation = z.infer<typeof playerNationSchema>;

/** content/battle/campaign.json: what a battle costs and brings, and how fighters are met on the map. */
export const campaignSchema = z
  .object({
    note: z.string().optional(),
    /** Battles one player can lead at the same time. */
    parallel: z.number().int().min(1).max(20),
    /** The fewest squads that may go to a battle. */
    squadsMin: z.number().int().min(1).max(12),
    /** Fighters a new player starts with. */
    starter: z.record(playerNationSchema, army),
    /** How much the strength of the enemy (`foeShare` of a scenario) differs from one battle to the next. */
    foeSpread: percent,
    /** Of the fallen, how many come back after the battle. */
    returnShare: percent,
    /** Of one beaten enemy squad, how many join the winner. */
    joinShare: percent,
    /** How often a victory brings a card that opens a hidden building of the own nation. */
    cardChance: percent,
    rewards: z.object(
      Object.fromEntries(battleFormatIds.map((id) => [id, amounts])) as Record<BattleFormat, typeof amounts>,
    ),
    wild: z
      .object({
        /** How many cells have somebody in them. */
        chance: percent,
        /** Everybody moves on after so many hours. */
        periodHours: z.number().int().min(1),
        /** Rest between two meetings of one player. */
        restMinutes: z.number().int().min(0),
        /** How far around the player the map shows them, in cells, and from how far they can be called. */
        showSteps: z.number().int().min(0).max(4),
        takeSteps: z.number().int().min(0).max(4),
        maxLocationAgeMinutes: z.number().positive(),
      })
      .strict(),
    notify: z
      .object({
        /** Nobody is woken up while they look at the battle: seconds since the last look. */
        quietSeconds: z.number().int().min(0),
        /** The least time between two notes about one battle; the end of a battle is always told. */
        gapMinutes: z.number().int().min(0),
      })
      .strict(),
  })
  .strict();
type BattleFormat = (typeof battleFormatIds)[number];
export type Campaign = z.infer<typeof campaignSchema>;

const picture = z.string().regex(/^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$/, "a picture as a data url");

/** A fighter an admin made in the forge: a recipe, the troop whose strength it takes, and where players get it. */
export const forgedFighterSchema = z
  .object({
    recipe: modelRecipeSchema,
    base: idSchema,
    /** A small picture of the figure. */
    portrait: picture.max(200_000).optional(),
    /** A painted texture over the figure. */
    skin: picture.max(1_500_000).optional(),
    source: z
      .discriminatedUnion("kind", [
        z.object({ kind: z.literal("map"), terrain: z.array(terrainSchema).min(1) }).strict(),
        z
          .object({ kind: z.literal("building"), dwelling: idSchema, perDay: z.number().int().min(1).max(200) })
          .strict(),
      ])
      .optional(),
  })
  .strict();
export type ForgedFighter = z.infer<typeof forgedFighterSchema>;

export interface TroopSources {
  troops: Record<string, Troop>;
  dwellings: TroopDwelling[];
  wilds: TroopWilds;
}

/** The game's own fighters, buildings and places together with what the forge has added. */
export function withForged(game: TroopSources, forged: readonly ForgedFighter[]): TroopSources {
  const troops = { ...game.troops };
  const byTerrain = { ...game.wilds.byTerrain };
  let dwellings = game.dwellings;
  for (const { recipe, base, source } of forged) {
    const model = game.troops[base];
    if (!model) continue;
    troops[recipe.id] = { ...model, id: recipe.id, name: recipe.name, model: recipe.id };
    if (source?.kind === "building") {
      dwellings = dwellings.map((d) => {
        if (d.id !== source.dwelling || d.fighters.some((f) => f.troop === recipe.id)) return d;
        const levels = d.fighters[0]?.perDay.length ?? 1;
        // Every level brings half of the first one more.
        const perDay = Array.from({ length: levels }, (_, i) => Math.round((source.perDay * (2 + i)) / 2));
        return { ...d, fighters: [...d.fighters, { troop: recipe.id, perDay }] };
      });
    } else if (source) {
      const most = Math.max(1, Math.round(model.count * 0.4));
      for (const t of source.terrain) {
        byTerrain[t] = [{ troop: recipe.id, weight: 3, joins: [Math.ceil(most / 2), most] }, ...(byTerrain[t] ?? [])];
      }
    }
  }
  return { troops, dwellings, wilds: { ...game.wilds, byTerrain } };
}
