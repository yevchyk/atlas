import { z } from "zod";
import { terrainIds } from "../content/schemas";
import { createRng, pickWeighted, seedFromString } from "../random/rng";

export const lairConfigSchema = z
  .object({
    note: z.string().optional(),
    /** Which creatures sit in lairs on each terrain, and how often. */
    byTerrain: z.record(
      z.enum(terrainIds),
      z.array(z.object({ creature: z.string().min(1), weight: z.number().positive() })).min(1),
    ),
    growth: z.object({
      /** Creatures per stack at the start of the period: startBase + startPerLevel × level. */
      startBase: z.number().int().min(1),
      startPerLevel: z.number().int().min(0),
      /** Creatures each stack gains per hour: perHourPerLevel × level. */
      perHourPerLevel: z.number().min(0),
      /** The most a stack grows to: capBase + capPerLevel × level. */
      capBase: z.number().int().min(1),
      capPerLevel: z.number().int().min(0),
    }),
  })
  .superRefine((config, ctx) => {
    for (const terrain of terrainIds) {
      if (!config.byTerrain[terrain]) {
        ctx.addIssue({ code: "custom", message: `no lair creatures for terrain "${terrain}"`, path: ["byTerrain"] });
      }
    }
  });
export type LairConfig = z.infer<typeof lairConfigSchema>;

export interface LairStack {
  creatureId: string;
  row: "front" | "back";
  slot: number;
}

/**
 * The lair's line-up, fixed by its object id: as many stacks as its level (1–3), creatures that fit the
 * terrain. Front row first; a creature that fights from range goes to the back by the caller's choice.
 */
export function planLair(objectId: string, terrain: string, level: number, config: LairConfig): LairStack[] {
  const pool = config.byTerrain[terrain as (typeof terrainIds)[number]] ?? Object.values(config.byTerrain)[0] ?? [];
  const rng = createRng(seedFromString(`lair:${objectId}`));
  const stacks = Math.min(3, Math.max(1, level));
  return Array.from({ length: stacks }, (_, i) => ({
    creatureId:
      pool[
        pickWeighted(
          rng,
          pool.map((p) => p.weight),
        )
      ]?.creature ?? "",
    row: "front" as const,
    slot: i,
  }));
}

/** Creatures in each lair stack after `hours` of growth (lazy: computed, never ticked). */
export function lairStackCount(level: number, hours: number, config: LairConfig): number {
  const g = config.growth;
  const start = g.startBase + g.startPerLevel * level;
  const cap = g.capBase + g.capPerLevel * level;
  return Math.min(cap, start + Math.floor(Math.max(0, hours) * g.perHourPerLevel * level));
}

export function lairStackCap(level: number, config: LairConfig): number {
  return config.growth.capBase + config.growth.capPerLevel * level;
}
