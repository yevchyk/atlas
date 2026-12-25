import { z } from "zod";
import type { WalletChanges } from "../economy/wallet";
import type { TroopDwelling, TroopWilds } from "./dwellings";
import { battleFormatIds, leaderSkills, type SpellId, type Troop, troopClassIds, troopTraitIds } from "./field";
import { modelRecipeSchema, nationSchema } from "./models";
import { idSchema, resourceIdSchema, terrainSchema } from "./schemas";

const percent = z.number().int().min(0).max(100);
const amounts = z.record(resourceIdSchema, z.number().int().min(0));
const army = z.record(idSchema, z.number().int().min(1));
const count = z.number().int().min(0);
const doctrine = z.enum(["aggressive", "defensive", "focus-strongest", "protect-temporary"]);
/** A name, a recipe in content/models, and what this leader can do. */
const figure = z.object({ name: z.string().min(1), model: idSchema, ...leaderSkills }).strict();

/** Nations a player can belong to; the wild ones belong to nobody. */
export const playerNationSchema = nationSchema.exclude(["wild"]);
export type PlayerNation = z.infer<typeof playerNationSchema>;

/** content/battle/campaign.json: what a battle costs and brings, and how fighters are met on the map. */
export const campaignSchema = z
  .object({
    note: z.string().optional(),
    /** Battles one player can lead at the same time. */
    parallel: z.number().int().min(1).max(20),
    /** A battle nobody else waits for can stand still for so long; then it goes on by itself. */
    pauseHours: z.number().int().min(1).max(48),
    /** The fewest squads that may go to a battle. */
    squadsMin: z.number().int().min(1).max(12),
    /** Fighters a new player starts with. */
    starter: z.record(playerNationSchema, army),
    /** How much the strength of the enemy (`foeShare` of a scenario) differs from one battle to the next. */
    foeSpread: percent,
    /** Of the fallen, how many come back after the battle. */
    returnShare: percent,
    /**
     * The first battles forgive: more of the fallen come back, and the enemy of a scenario is weaker. `foeShare` goes
     * battle by battle, so that every one of them asks for a little more; the last number stays till the end.
     */
    novice: z.object({ battles: count, returnShare: percent, foeShare: z.array(percent).min(1) }).strict(),
    /** Of one beaten enemy squad, how many join the winner. */
    joinShare: percent,
    /** For the first victory over every kind of beasts that lives on the map. */
    firstWin: amounts,
    /** How often a victory brings a card that opens a hidden building of the own nation. */
    cardChance: percent,
    rewards: z.object(
      Object.fromEntries(battleFormatIds.map((id) => [id, amounts])) as Record<BattleFormat, typeof amounts>,
    ),
    /**
     * What a player may stake on a ready battle, the calm one first: how strong the enemy is and how much the
     * victory pays, both in percent of the usual.
     */
    stakes: z
      .array(
        z
          .object({
            id: idSchema,
            name: z.string().min(1).max(24),
            foe: z.number().int().min(100).max(300),
            loot: z.number().int().min(100).max(1000),
          })
          .strict(),
      )
      .min(1),
    /** The captain's gift to whoever has won the first battle; given once. */
    lesson: amounts,
    /** Practice battles (scenarios with the own army) that pay in one day; further ones only teach. */
    paidDrillsPerDay: z.number().int().min(0),
    leaders: z
      .object({
        note: z.string().optional(),
        /** Everybody has one from the start; heroes made of cards come on top. */
        captains: z.record(playerNationSchema, figure),
        /** The 3D figure and the skills of a hero card, by creature; all others take after the captain. */
        cards: z.record(idSchema, z.object({ model: idSchema, ...leaderSkills }).strict()),
        /** How many spells of their own list a leader knows, by level; higher levels know as many as the last one. */
        spellsByLevel: z.array(z.number().int().min(1)).min(1),
        /** Every level after the first brings so much more mana to the start of a battle. */
        manaPerLevel: z.number().int().min(0).max(10),
        /** What a leader learns from a victory; from anything else only `xpLost` percent of it. */
        xp: z.object({ quick: count, medium: count, long: count }).strict(),
        xpLost: percent,
      })
      .strict(),
    lair: z
      .object({
        note: z.string().optional(),
        /** How far from the worth of its level a lair may be. */
        spread: percent,
        /** A small army against a lair: how strong it may be at most, and what the victory adds to the treasure. */
        bold: z
          .object({ note: z.string().optional(), share: z.number().int().min(1), more: z.number().int().min(1) })
          .strict(),
        /** What a lair is like: who lives there and how they fight. Drawn by weight from those its terrain can fill. */
        kinds: z
          .array(
            z
              .object({
                id: idSchema,
                name: z.string().min(1),
                /** What to do about them, in one line. */
                hint: z.string().min(1),
                doctrine,
                /** Only fighters of these classes, or with these traits; everybody when neither is given. */
                classes: z.array(z.enum(troopClassIds)).default([]),
                traits: z.array(z.enum(troopTraitIds)).default([]),
                /** Some of them wait at the sides of the road. */
                flanks: z.boolean().default(false),
                /** The least level of a lair like this. */
                from: z.number().int().min(1).default(1),
                weight: z.number().positive(),
              })
              .strict(),
          )
          .min(1),
        /** One of these lies beside the treasure of a lair, times its level. */
        extras: z.array(amounts).min(1),
        /** The beast of the day; its strength and treasure are those of the last level. */
        beast: z
          .object({
            note: z.string().optional(),
            hint: z.string().min(1),
            doctrine,
            troops: z
              .array(
                z
                  .object({
                    troop: idSchema,
                    /** So many follow somebody who beats it for the first time. */
                    joins: z.number().int().min(1),
                    weight: z.number().positive(),
                  })
                  .strict(),
              )
              .min(1),
          })
          .strict(),
        /** The first one is level 1; the last one is the beast of the day. */
        levels: z
          .array(
            z
              .object({
                name: z.string().min(1),
                format: z.enum(battleFormatIds),
                worth: z.number().int().min(100),
                /** What a victory teaches the player and the leader. */
                xp: count,
                boss: z.boolean().default(false),
                loot: amounts,
              })
              .strict(),
          )
          .min(1),
        /** Who leads the beasts of a big lair, by terrain. */
        bosses: z.record(terrainSchema, figure),
        /** A ready field for a lair whose own place does not suit a battle or cannot be reached. */
        spareFields: z.record(terrainSchema, idSchema),
      })
      .strict(),
    wild: z
      .object({
        /** How many cells have somebody in them. */
        chance: percent,
        /** Everybody moves on after so many hours. */
        periodHours: z.number().int().min(1),
        /** Rest between two meetings of one player. */
        restMinutes: z.number().int().min(0),
        /** Newcomers get used to the rest on the march: so many cells away from the last call nobody waits. */
        restSteps: z.number().int().positive(),
        /** Meetings of one player in one period. */
        perPeriod: z.number().int().min(1),
        /** How far around the player the map shows them, in cells, and from how far they can be called. */
        showSteps: z.number().int().min(0).max(4),
        takeSteps: z.number().int().min(0).max(4),
        /** Or so many metres, even over the border of a cell: nobody sees that border on the map. */
        takeMeters: z.number().int().min(0).max(400),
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
export type Stake = Campaign["stakes"][number];

/** The stake a player has named, or the calm one. */
export const stakeOf = ({ stakes }: Pick<Campaign, "stakes">, id?: string | null): Stake =>
  stakes.find((s) => s.id === id) ?? (stakes[0] as Stake);

/**
 * How strong the enemy is, percent of what is even. The first battles are easier only for those who ask for a calm
 * one: whoever stakes more gets the enemy they have asked for.
 */
export const foeAt = (stake: Pick<Stake, "foe">, novice: number): number =>
  stake.foe > 100 ? stake.foe : Math.round((stake.foe * novice) / 100);

/** What a victory pays at a stake. */
export function stakedLoot(loot: Readonly<WalletChanges>, stake: Pick<Stake, "loot">): WalletChanges {
  return Object.fromEntries(Object.entries(loot).map(([id, n]) => [id, Math.round(((n ?? 0) * stake.loot) / 100)]));
}

/** The spells a leader knows at this level, and the next one with the level that teaches it. */
export function spellsKnown(
  list: readonly SpellId[],
  level: number,
  byLevel: readonly number[],
): { spells: SpellId[]; next: { spell: SpellId; level: number } | null } {
  const at = (l: number) => byLevel[Math.min(byLevel.length, Math.max(1, l)) - 1] ?? list.length;
  const known = at(level);
  const step = byLevel.findIndex((n, i) => i + 1 > level && n > known);
  const spell = list[known];
  return { spells: list.slice(0, known), next: spell && step >= 0 ? { spell, level: step + 1 } : null };
}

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
