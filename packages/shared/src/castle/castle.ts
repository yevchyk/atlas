import { z } from "zod";
import { idSchema, rarityIds, resourceIdSchema } from "../content/schemas";
import type { LngLat } from "../field/cut";
import { WORLD_CELL_RESOLUTION } from "../geo/cells";
import type { LatLng } from "../geo/geo";

/** Sieges (issue C8): who may besiege, from how far, and what the siege engines cost. */
export const siegeRulesSchema = z.object({
  /**
   * A siege starts from within this distance of the castle's public point (owner's decision: 1 km),
   * so nobody has to come to another player's door.
   */
  radiusMeters: z.number().positive().max(10_000),
  /** The attacker's player level needed to besiege. */
  minPlayerLevel: z.number().int().min(1),
  engineCost: z.object({
    /** Siege engines against a castle whose owner has the same level. */
    base: z.record(resourceIdSchema, z.number().int().min(0)),
    /** Dearer by this share per level the defender is below the attacker. */
    perLevelBelow: z.number().min(0),
    /** Cheaper by this share per level the defender is above the attacker, down to `minShare`. */
    perLevelAbove: z.number().min(0),
    minShare: z.number().min(0).max(1),
    /**
     * Against a weaker defender the engines cost at least this many times the most a siege can take
     * (the plunder ceiling): besieging the weak never pays.
     */
    weakerMargin: z.number().min(1),
  }),
  /** Share of the castle's storage a won siege can take at most (issue C9 uses it). */
  plunderShare: z.number().min(0).max(1),
  /** Defends a castle with no usable garrison: this creature, this many per town-hall level. */
  militia: z.object({ creature: idSchema, perTownHallLevel: z.number().int().min(1) }),
  /** How the defending side plays (it is not there to move). */
  defenderStrategy: z.enum(["aggressive", "defensive", "focus-strongest", "protect-temporary"]),
  /** What a lost siege does to the castle (issue C9). The castle itself is never destroyed. */
  consequences: z.object({
    /** How many working buildings get damaged (they stand but stop working until repaired). */
    damagedBuildings: z.number().int().min(0),
    /** Buildings a siege never damages. */
    neverDamaged: z.array(idSchema),
    /** A repair costs this share of the building's current level. */
    repairShare: z.number().min(0).max(1),
    /** Income and recruit growth run at `debuffShare` for this long after the loss. */
    debuffHours: z.number().min(0),
    debuffShare: z.number().min(0).max(1),
    /** Then the castle cannot be besieged for this many days (counted after the debuff). */
    shieldDays: z.number().min(0),
  }),
});
export type SiegeRules = z.infer<typeof siegeRulesSchema>;

/** Rules for placing castles (issue C1): content/castle/rules.json. */
export const castleRulesSchema = z
  .object({
    note: z.string().optional(),
    /** Factions a new castle can take. Each must exist in content/factions.json (checked by a test). */
    factions: z.array(idSchema).min(1),
    /** Which of them a castle takes from the nation of its owner. */
    nations: z.object({ volnytsia: idSchema, kniazivstvo: idSchema, zona: idSchema }).strict(),
    /** No two castles closer than this on the map, measured between their public points: neighbours both have room. */
    minDistanceMeters: z.number().min(0).max(10_000),
    /** A castle moves at most once in this many days. */
    relocateCooldownDays: z.number().min(0),
    /** Whoever has not liked the first place moves without waiting. */
    firstMoveFree: z.boolean(),
    /** Places a player chooses from when a castle is founded or moved, a walk away from one another. */
    sites: z.object({ offered: z.number().int().min(1).max(8), apartMeters: z.number().min(0).max(1000) }).strict(),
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
      /** A young castle grows fast: while all its levels together are fewer than this, nothing takes over `minutes`. */
      helpers: z
        .object({ levels: z.number().int().min(1), minutes: z.number().int().min(1) })
        .strict()
        .optional(),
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
    /** Sieges (issue C8). */
    siege: siegeRulesSchema,
  })
  .refine((rules) => Object.values(rules.nations).every((id) => rules.factions.includes(id)), {
    message: "every nation needs one of the factions",
  })
  .refine((rules) => rules.publicResolution < WORLD_CELL_RESOLUTION, {
    message: "publicResolution must be coarser than the world cells, or the public point would give the cell away",
  });
export type CastleRules = z.infer<typeof castleRulesSchema>;

/** The owner's own castle. */
export interface CastleView {
  id: string;
  name: string;
  faction: string;
  /** Where the castle is shown on the map (the public point), not where the owner stood. */
  lat: number;
  lng: number;
  placedAt: string;
  /** When the castle may move again. */
  relocateAfter: string;
}

/** GET /castle/sites: where a castle may stand for everyone to see it, when it is founded from here. */
export interface CastleSitesView {
  sites: LatLng[];
}

/** Someone else's castle: only the public point, nothing about the owner's real location. */
export interface PublicCastleView {
  id: string;
  name: string;
  ownerName: string;
  faction: string;
  lat: number;
  lng: number;
  distance: number;
  mine: boolean;
  /** Corners of the yard around the castle. What stands in it only a scout sees. */
  yard: LngLat[];
}

/** When a castle placed at `placedAt` may move again, after it has moved so many times. */
export function relocateAfter(
  placedAt: number,
  moves: number,
  rules: Pick<CastleRules, "relocateCooldownDays" | "firstMoveFree">,
): number {
  return moves === 0 && rules.firstMoveFree ? placedAt : placedAt + rules.relocateCooldownDays * 86_400_000;
}
