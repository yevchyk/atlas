import { z } from "zod";
import { resourceIdSchema, terrainIds } from "../content/schemas";
import { createRng, pickWeighted, seedFromString } from "../random/rng";

/**
 * World objects: mills, mines and the like that the game generates in every cell.
 * The catalogue is data (content/world/objects.json); this file holds its schema and the
 * pure, deterministic planner: same cell + same period → same objects, on any machine.
 */

const weightedSchema = z
  .object({ values: z.array(z.number().int().min(0)).min(1), weights: z.array(z.number().min(0)).min(1) })
  .refine((w) => w.values.length === w.weights.length, "values and weights must have the same length")
  .refine((w) => w.weights.some((x) => x > 0), "at least one weight must be positive");

export const worldObjectKindSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().min(1),
  description: z.string().min(1),
  /** What it produces: a resource, "rare-random" (a random rare resource each time) or null (nothing steady). */
  resource: z.union([resourceIdSchema, z.literal("rare-random"), z.null()]),
  /** Resource per hour for an outpost collecting from it, per object level. 0 for one-off objects. */
  ratePerHour: z.number().min(0).max(10_000),
  /** Relative chance per terrain kind; missing terrain = never there. */
  terrainWeights: z.record(z.enum(terrainIds), z.number().min(0)),
  icon: z.string().min(1),
});
export type WorldObjectKind = z.infer<typeof worldObjectKindSchema>;

export const worldObjectsConfigSchema = z
  .object({
    note: z.string().optional(),
    /** Objects are redrawn every period (UTC-aligned). */
    periodHours: z
      .number()
      .int()
      .min(1)
      .max(24 * 14),
    perCell: z
      .object({ counts: z.array(z.number().int().min(0)).min(1), weights: z.array(z.number().min(0)).min(1) })
      .refine((w) => w.counts.length === w.weights.length, "counts and weights must have the same length"),
    levels: weightedSchema,
    /** Cells where less than this share is allowed (forbidden zones) get no objects. */
    minAllowedShare: z.number().min(0).max(1),
    objects: z.array(worldObjectKindSchema).min(1),
  })
  .superRefine((config, ctx) => {
    config.objects.forEach((o, i) => {
      if (o.resource === null && o.ratePerHour > 0) {
        ctx.addIssue({ code: "custom", message: "an object without a resource cannot produce", path: ["objects", i] });
      }
      if (o.resource !== null && o.ratePerHour === 0) {
        ctx.addIssue({ code: "custom", message: "a producing object needs ratePerHour > 0", path: ["objects", i] });
      }
    });
    const ids = config.objects.map((o) => o.id);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: "custom", message: "object ids must be unique", path: ["objects"] });
    }
    // Minimum density: every terrain must be able to get at least one object.
    for (const terrain of terrainIds) {
      if (!config.objects.some((o) => (o.terrainWeights[terrain] ?? 0) > 0)) {
        ctx.addIssue({ code: "custom", message: `no object can appear on terrain "${terrain}"`, path: ["objects"] });
      }
    }
    if (Math.min(...config.perCell.counts.filter((_, i) => (config.perCell.weights[i] ?? 0) > 0)) < 1) {
      ctx.addIssue({
        code: "custom",
        message: "every possible per-cell count must be at least 1 (minimum density)",
        path: ["perCell"],
      });
    }
  });
export type WorldObjectsConfig = z.infer<typeof worldObjectsConfigSchema>;

/** Index of the generation period containing `time` (ms since epoch). */
export function periodOf(time: number, periodHours: number): number {
  return Math.floor(time / (periodHours * 3_600_000));
}

/** When a period starts and ends (ms since epoch). */
export function periodBounds(period: number, periodHours: number): { start: number; end: number } {
  const length = periodHours * 3_600_000;
  return { start: period * length, end: (period + 1) * length };
}

/** Stable 32-bit seed for one cell in one period. `salt` separates independent streams (kinds vs positions). */
export function cellSeed(cell: string, period: number, salt = "objects"): number {
  return seedFromString(`${salt}:${cell}:${period}`);
}

export interface PlannedObject {
  /** Stable id: the same object keeps it for the whole period. */
  id: string;
  kind: string;
  level: number;
}

export interface CellPlanInput {
  cell: string;
  period: number;
  terrain: string;
  /** Share of the cell outside forbidden zones (0..1). */
  allowedShare: number;
}

/** Decides how many objects a cell gets this period, and which. Positions are chosen separately (PostGIS). */
export function planCell(input: CellPlanInput, config: WorldObjectsConfig): PlannedObject[] {
  if (input.allowedShare < config.minAllowedShare) return [];
  const candidates = config.objects.filter((o) => (o.terrainWeights[input.terrain as never] ?? 0) > 0);
  // Unknown terrain (should not happen with validated content): fall back to every object equally.
  const pool = candidates.length > 0 ? candidates : config.objects;
  const weights = pool.map((o) => (candidates.length > 0 ? (o.terrainWeights[input.terrain as never] ?? 0) : 1));

  const rng = createRng(cellSeed(input.cell, input.period));
  const count = config.perCell.counts[pickWeighted(rng, config.perCell.weights)] ?? 1;
  const objects: PlannedObject[] = [];
  for (let index = 0; index < count; index++) {
    const kind = pool[pickWeighted(rng, weights)] as WorldObjectKind;
    const level = config.levels.values[pickWeighted(rng, config.levels.weights)] ?? 1;
    objects.push({ id: `${input.cell}-${input.period}-${index}`, kind: kind.id, level });
  }
  return objects;
}
