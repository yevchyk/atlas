import { z } from "zod";
import { objectResource, type ProducingObject } from "../economy/outposts";
import type { WalletChanges } from "../economy/wallet";
import { seedFromString } from "../random/rng";
import type { WorldObjectKind } from "./objects";

/** content/world/handfuls.json: what a walker takes by hand from mills, mines and fairs. */
export const handfulRulesSchema = z
  .object({
    note: z.string().optional(),
    /** A handful is what the place gives in so many hours. */
    hours: z.number().positive().max(24),
    /** So many handfuls in one period of objects, one from each place. */
    perPeriod: z.number().int().min(1).max(100),
    xp: z.number().int().min(0),
  })
  .strict();
export type HandfulRules = z.infer<typeof handfulRulesSchema>;

/** A handful from a place, or null where there is nothing to take: a chest, a lair. */
export function handfulOf(
  object: ProducingObject,
  kinds: readonly Pick<WorldObjectKind, "id" | "resource" | "ratePerHour">[],
  rules: Pick<HandfulRules, "hours">,
): WalletChanges | null {
  const kind = kinds.find((k) => k.id === object.kind);
  const resource = kind && objectResource(object.id, kind.resource);
  if (!kind || !resource) return null;
  return { [resource]: Math.max(1, Math.floor(kind.ratePerHour * object.level * rules.hours)) };
}

const MARKS = 1024;
/**
 * What is remembered about a handful instead of the place itself. One mark fits thousands of places, so a list of
 * them does not tell where somebody has walked; now and then an untouched place seems to be empty, and that is fine.
 */
export const handfulMark = (playerId: string, objectId: string): number =>
  seedFromString(`handful:${playerId}:${objectId}`) % MARKS;

/** POST /world/places/:id/handful */
export interface HandfulResult {
  gained: WalletChanges;
  /** How many more can be taken in this period. */
  left: number;
}
