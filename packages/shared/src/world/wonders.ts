import { z } from "zod";
import type { ArmyView } from "../api/army";
import type { TroopDwelling } from "../content/dwellings";
import { idSchema } from "../content/schemas";
import { type CellId, cellCenter, cellEdgeMeters } from "../geo/cells";
import { distanceMeters, type LatLng } from "../geo/geo";

/**
 * Places of power: well-known real places of Ukraine, one in every region. Whoever comes there takes home a house for
 * fighters. Where it is not safe the same house is earned beside the player's own castle, and nobody is asked to go.
 */

const lat = z.number().min(44).max(53);
const lng = z.number().min(22).max(41);
const town = z.tuple([lat, lng]);

/** content/world/wonders.json */
export const wonderRulesSchema = z
  .object({
    note: z.string().optional(),
    /** How close one has to come, metres, where a place does not say otherwise. */
    metres: z.number().int().min(100).max(2000),
    /** Lairs to win near home where nobody is asked to go. */
    lairs: z.number().int().min(1).max(100),
    regions: z
      .array(
        z
          .object({
            id: idSchema,
            name: z.string().min(1),
            /** Larger towns, latitude first: a castle belongs to the region of the nearest one. */
            towns: z.array(town).min(1),
          })
          .strict(),
      )
      .min(1),
    wonders: z
      .array(
        z
          .object({
            id: idSchema,
            region: idSchema,
            name: z.string().min(1),
            /** One or two sentences: the tale of the place and of who lives there. */
            about: z.string().min(1).max(240),
            /** Where it is. Without it the place waits for better days, and its house is earned near home. */
            at: town.optional(),
            metres: z.number().int().min(100).max(2000).optional(),
            /** What it gives: the first of these houses that the player has not got yet. */
            dwellings: z.array(idSchema).min(1),
          })
          .strict(),
      )
      .min(1),
  })
  .strict()
  .refine((r) => r.wonders.every((w) => r.regions.some((x) => x.id === w.region)), {
    message: "a place belongs to a region of the list",
  })
  .refine((r) => r.regions.every((x) => r.wonders.some((w) => w.region === x.id)), {
    message: "every region has a place of its own",
  })
  .refine((r) => new Set(r.wonders.map((w) => w.id)).size === r.wonders.length, { message: "ids are unique" });
export type WonderRules = z.infer<typeof wonderRulesSchema>;
export type Wonder = WonderRules["wonders"][number];

/** GET /wonders: one place as the player sees it. */
export interface WonderView {
  id: string;
  name: string;
  region: string;
  about: string;
  /** Null where nobody is asked to go. */
  at: LatLng | null;
  /** How close one has to come. */
  metres: number;
  /** The house it would give now; null when the player has everything it has. */
  gives: string | null;
  /** Its present is taken: one from every place. */
  taken: boolean;
  /** How far the task near home is; only where nobody is asked to go. */
  task: { won: number; need: number } | null;
}

/** GET /wonders */
export interface WondersView {
  /** The region of the player's castle; null without one. */
  home: string | null;
  /** Places whose present the player can take right where they stand. */
  near: string[];
  wonders: WonderView[];
}

/** POST /wonders/:id */
export interface WonderGift {
  dwelling: string;
  /** False when all places are taken and it waits in the archive. */
  stands: boolean;
  army: ArmyView;
}

/** The region of a castle: that of the nearest large town. */
export function regionOf(at: LatLng, { regions }: Pick<WonderRules, "regions">): string {
  let best = { id: "", away: Number.POSITIVE_INFINITY };
  for (const { id, towns } of regions)
    for (const [lat, lng] of towns) {
      const away = distanceMeters(at, { lat, lng });
      if (away < best.away) best = { id, away };
    }
  return best.id;
}

/** What a place gives to somebody who has these houses, standing or in the archive. */
export const wonderGift = (
  w: Pick<Wonder, "dwellings">,
  built: ReadonlySet<string>,
  dwellings: readonly Pick<TroopDwelling, "id">[],
): string | null => w.dwellings.find((id) => !built.has(id) && dwellings.some((d) => d.id === id)) ?? null;

/**
 * The server knows only the cell of a player. It lets in whoever may be within `metres` of the place: the phone counts
 * the metres themselves.
 */
export const atWonder = (here: CellId, at: LatLng, metres: number): boolean =>
  distanceMeters(cellCenter(here), at) <= metres + cellEdgeMeters();
