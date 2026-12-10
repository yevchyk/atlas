import { z } from "zod";
import { idSchema, rarityIds, resourceIdSchema } from "../content/schemas";
import { WORLD_CELL_RESOLUTION } from "../geo/cells";

/** Rules for placing castles (issue C1): content/castle/rules.json. */
export const castleRulesSchema = z
  .object({
    note: z.string().optional(),
    /** Factions a new castle can take. Each must exist in content/factions.json (checked by a test). */
    factions: z.array(idSchema).min(1),
    /** No two castles closer than this, measured between the cells their owners stood in. */
    minDistanceMeters: z.number().min(0).max(10_000),
    /** A castle moves at most once in this many days. */
    relocateCooldownDays: z.number().min(0),
    /**
     * Other players see the castle at an allowed point of the coarser cell at this H3 resolution that
     * contains the owner's cell, never at the owner's address. 8 ≈ 0.7 km².
     */
    publicResolution: z.number().int().min(5),
    presence: z.object({
      /** The player's reported cell must be at most this old. */
      maxLocationAgeMinutes: z.number().positive(),
      /** 0: the player must stand in the cell where the castle goes. */
      placeMaxCellSteps: z.number().int().min(0),
    }),
    /** Buildings a new castle starts with, and their levels (issue C2). */
    startingBuildings: z.record(idSchema, z.number().int().min(1)),
    construction: z.object({
      /** How many buildings may be under construction at once. */
      parallel: z.number().int().min(1).max(10),
      /** Share of the cost given back when a construction is cancelled. */
      cancelRefundShare: z.number().min(0).max(1),
      /** Whether starting a construction needs the player near the castle. */
      requiresPresence: z.boolean(),
      presenceMaxCellSteps: z.number().int().min(0),
    }),
    /** Castle income (issue C3): buildings with `income` fill the castle's storage. */
    income: z.object({
      /** Storage cap before any building raises it. */
      baseStorage: z.record(resourceIdSchema, z.number().int().min(0)),
      /** Whether taking the income needs the player near the castle. */
      collectRequiresPresence: z.boolean(),
      collectMaxCellSteps: z.number().int().min(0),
    }),
    /** Recruiting permanent cards in the castle (issue C4). */
    recruit: z.object({
      /** Price of one card by the creature's rarity. Every rarity must be priced (checked by a test). */
      cost: z.record(z.enum(rarityIds), z.record(resourceIdSchema, z.number().int().min(0))),
      /** Unrecruited cards pile up for at most this many weeks of growth. */
      capWeeks: z.number().positive().max(52),
      /** A newly built dwelling has its first week's cards ready at once. */
      firstWeekAtOnce: z.boolean(),
      requiresPresence: z.boolean(),
      presenceMaxCellSteps: z.number().int().min(0),
    }),
    /** The castle market (issue C6): what each resource is worth in gold when exchanged with the game. */
    market: z.object({
      values: z.record(resourceIdSchema, z.number().positive()),
    }),
  })
  .refine((rules) => rules.publicResolution < WORLD_CELL_RESOLUTION, {
    message: "publicResolution must be coarser than the world cells, or the public point would give the cell away",
  });
export type CastleRules = z.infer<typeof castleRulesSchema>;

/** The owner's own castle. */
export interface CastleView {
  id: string;
  faction: string;
  /** Where the castle is shown on the map (the public point), not where the owner stood. */
  lat: number;
  lng: number;
  placedAt: string;
  /** When the castle may move again. */
  relocateAfter: string;
}

/** Someone else's castle: only the public point, nothing about the owner's real location. */
export interface PublicCastleView {
  id: string;
  ownerName: string;
  faction: string;
  lat: number;
  lng: number;
  distance: number;
  mine: boolean;
}

/** When a castle placed at `placedAt` may move again. */
export function relocateAfter(placedAt: number, rules: Pick<CastleRules, "relocateCooldownDays">): number {
  return placedAt + rules.relocateCooldownDays * 86_400_000;
}
