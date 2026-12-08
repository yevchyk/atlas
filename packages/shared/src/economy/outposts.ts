import { z } from "zod";
import { type ResourceId, resourceIdSchema, resourceIds } from "../content/schemas";
import { seedFromString } from "../random/rng";
import type { WorldObjectsConfig } from "../world/objects";

export const outpostConfigSchema = z.object({
  note: z.string().optional(),
  maxPerPlayer: z.number().int().min(1).max(100),
  /** Paid from the wallet when placing. */
  cost: z.record(resourceIdSchema, z.number().int().positive()),
  /** A new player can place the first outpost without paying, or they could never start. */
  firstOutpostFree: z.boolean(),
  collectRadiusMeters: z.number().positive().max(2000),
  /** The most an outpost holds of each resource; production stops there until collected. */
  storageCap: z.record(resourceIdSchema, z.number().int().positive()),
  presence: z.object({
    /** The player's reported cell must be at most this old. */
    maxLocationAgeMinutes: z.number().positive(),
    /** 0: the player must stand in the cell where the outpost goes. */
    placeMaxCellSteps: z.number().int().min(0),
    /** Whether collecting needs the player near the outpost. */
    collectRequiresPresence: z.boolean(),
    collectMaxCellSteps: z.number().int().min(0),
  }),
  /** Production older than this many object periods is not replayed (the storage is full by then). */
  maxCatchUpPeriods: z.number().int().min(1).max(60),
});
export type OutpostConfig = z.infer<typeof outpostConfigSchema>;

/** Resource amounts, possibly fractional (production accrues continuously). */
export type Amounts = Partial<Record<ResourceId, number>>;

export const rareResources: ResourceId[] = ["mercury", "sulfur", "crystal", "gems"];

/** Which resource an object produces: its own, or for "rare-random" a fixed rare resource derived from its id. */
export function objectResource(objectId: string, resource: string | null): ResourceId | null {
  if (resource === null) return null;
  if (resource === "rare-random") {
    return rareResources[seedFromString(`rare:${objectId}`) % rareResources.length] as ResourceId;
  }
  return resourceIds.includes(resource as ResourceId) ? (resource as ResourceId) : null;
}

export interface ProducingObject {
  id: string;
  kind: string;
  level: number;
}

/** Hourly production of a set of objects, by resource. */
export function productionRates(objects: ProducingObject[], catalogue: WorldObjectsConfig): Amounts {
  const rates: Amounts = {};
  for (const object of objects) {
    const kind = catalogue.objects.find((k) => k.id === object.kind);
    if (!kind) continue;
    const resource = objectResource(object.id, kind.resource);
    if (!resource || kind.ratePerHour <= 0) continue;
    rates[resource] = (rates[resource] ?? 0) + kind.ratePerHour * object.level;
  }
  return rates;
}

/**
 * Lazy accrual: what the storage holds after `hours` of production at `rates`, never above `caps`.
 * Nothing ticks in the background; the server calls this when someone looks or collects.
 */
export function accrue(stored: Amounts, rates: Amounts, hours: number, caps: Amounts): Amounts {
  const next: Amounts = { ...stored };
  if (hours <= 0) return next;
  for (const [resource, rate] of Object.entries(rates) as Array<[ResourceId, number]>) {
    if (rate <= 0) continue;
    const cap = caps[resource] ?? 0;
    const current = next[resource] ?? 0;
    next[resource] = Math.min(cap, current + rate * hours);
  }
  return next;
}

/** Splits storage into whole units to pay out now and the fractional remainder that stays. */
export function splitWhole(stored: Amounts): { whole: Amounts; remainder: Amounts } {
  const whole: Amounts = {};
  const remainder: Amounts = {};
  for (const [resource, amount] of Object.entries(stored) as Array<[ResourceId, number]>) {
    const units = Math.floor(amount + 1e-9);
    if (units > 0) whole[resource] = units;
    const rest = amount - units;
    if (rest > 1e-9) remainder[resource] = rest;
  }
  return { whole, remainder };
}
