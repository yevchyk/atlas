import { z } from "zod";

/**
 * Terrain of a world cell, derived from OpenStreetMap. The mapping from OSM tags to terrain
 * is data (content/world/terrain.json); this file holds its schema and the pure classifier.
 */

const idSchema = z.string().regex(/^[a-z][a-z0-9_]*$/);

/** Matches an OSM tag: `values: ["*"]` means any value of the key. */
export const tagMatchSchema = z.object({
  key: z.string().min(1),
  values: z.array(z.string().min(1)).min(1),
});
export type TagMatch = z.infer<typeof tagMatchSchema>;

export const terrainConfigSchema = z
  .object({
    kinds: z.array(z.object({ id: idSchema, name: z.string().min(1), description: z.string() })).min(1),
    /** In precedence order: where classes overlap, the earlier class wins (a wood inside a park is forest). */
    areaClasses: z.array(z.object({ id: idSchema, terrain: idSchema, match: z.array(tagMatchSchema).min(1) })).min(1),
    rules: z.object({
      /** Water covering at least this share of a cell makes it water, whatever else is there. */
      waterDominatesAt: z.number().min(0).max(1),
      /** Below this total mapped share, the cell gets the fallback terrain. */
      minCoverage: z.number().min(0).max(1),
      fallback: idSchema,
      mountains: z.object({
        points: z.array(tagMatchSchema).min(1),
        radiusMeters: z.number().positive(),
        minPoints: z.number().int().positive(),
        notOver: z.array(idSchema),
      }),
      /**
       * In a town, a cell with this much of a class has the character of that class, in this order: people go to the
       * river, not to the houses beside it.
       */
      character: z.array(z.object({ class: idSchema, from: z.number().min(0).max(1) })).default([]),
      center: z.object({
        /** A cell within this distance of a place node of that type is the town centre. */
        placeRadiusMeters: z.record(z.string(), z.number().positive()),
        notOver: z.array(idSchema),
      }),
      /** Where nothing is mapped, a cell close to a village or hamlet node is still part of the settlement. */
      settlement: z.object({
        placeRadiusMeters: z.record(z.string(), z.number().positive()),
        terrain: idSchema,
      }),
    }),
  })
  .superRefine((config, ctx) => {
    const kinds = new Set(config.kinds.map((k) => k.id));
    const check = (id: string, path: (string | number)[]) => {
      if (!kinds.has(id)) ctx.addIssue({ code: "custom", message: `unknown terrain kind "${id}"`, path });
    };
    config.areaClasses.forEach((c, i) => {
      check(c.terrain, ["areaClasses", i, "terrain"]);
    });
    check(config.rules.fallback, ["rules", "fallback"]);
    check(config.rules.settlement.terrain, ["rules", "settlement", "terrain"]);
    config.rules.mountains.notOver.forEach((id, i) => {
      check(id, ["rules", "mountains", "notOver", i]);
    });
    config.rules.center.notOver.forEach((id, i) => {
      check(id, ["rules", "center", "notOver", i]);
    });
    config.rules.character.forEach((c, i) => {
      if (config.areaClasses.some((a) => a.id === c.class)) return;
      ctx.addIssue({ code: "custom", message: `unknown area class "${c.class}"`, path: ["rules", "character", i] });
    });
    for (const id of ["mountains", "center"]) check(id, ["kinds"]);
    if (config.areaClasses.every((c) => c.id !== "water")) {
      ctx.addIssue({ code: "custom", message: 'an area class "water" is required', path: ["areaClasses"] });
    }
    const classIds = config.areaClasses.map((c) => c.id);
    if (new Set(classIds).size !== classIds.length) {
      ctx.addIssue({ code: "custom", message: "area class ids must be unique", path: ["areaClasses"] });
    }
  });
export type TerrainConfig = z.infer<typeof terrainConfigSchema>;

/** Terrain kind id from content/world/terrain.json, e.g. "forest". */
export type TerrainKind = string;

export function tagsMatch(tags: Record<string, string>, matches: TagMatch[]): boolean {
  return matches.some((m) => {
    const value = tags[m.key];
    return value !== undefined && (m.values.includes("*") || m.values.includes(value));
  });
}

/** The first (highest-precedence) area class whose rules match these OSM tags, or null. */
export function areaClassOf(tags: Record<string, string>, config: TerrainConfig): string | null {
  return config.areaClasses.find((c) => tagsMatch(tags, c.match))?.id ?? null;
}

/** What was measured in a cell. Coverage shares are after precedence, so they never overlap. */
export interface CellMeasurement {
  /** Share of the cell's area (0..1) covered by each area class. */
  coverage: Record<string, number>;
  /** Mountain points (peaks) within rules.mountains.radiusMeters of the cell centre. */
  mountainPoints: number;
  /** Distance in meters from the cell centre to the nearest place of each type (city, town...), if any nearby. */
  placeDistances: Record<string, number>;
}

export interface TerrainResult {
  terrain: TerrainKind;
  /** The area class covering most of the cell, or null when almost nothing is mapped. */
  dominant: string | null;
  /** Why this terrain was chosen. */
  reason: "water" | "dominant" | "fallback" | "character" | "center" | "mountains" | "settlement";
}

/** Decides a cell's terrain from what was measured in it. Pure and deterministic. */
export function classifyTerrain(measurement: CellMeasurement, config: TerrainConfig): TerrainResult {
  const { rules } = config;
  const terrainOfClass = new Map(config.areaClasses.map((c) => [c.id, c.terrain]));

  let dominant: string | null = null;
  let best = 0;
  let total = 0;
  // Iterate in precedence order so ties go to the more specific class.
  for (const areaClass of config.areaClasses) {
    const share = measurement.coverage[areaClass.id] ?? 0;
    total += share;
    if (share > best) {
      best = share;
      dominant = areaClass.id;
    }
  }

  if ((measurement.coverage.water ?? 0) >= rules.waterDominatesAt) {
    return { terrain: terrainOfClass.get("water") ?? "water", dominant, reason: "water" };
  }

  const mapped = total >= rules.minCoverage && dominant !== null;
  const base = mapped ? (terrainOfClass.get(dominant as string) ?? rules.fallback) : rules.fallback;

  const near = (radii: Record<string, number>) =>
    Object.entries(radii).some(([place, radius]) => {
      const distance = measurement.placeDistances[place];
      return distance !== undefined && distance <= radius;
    });

  const inCenter = near(rules.center.placeRadiusMeters);
  if (inCenter || base === rules.settlement.terrain) {
    const own = rules.character.find((c) => (measurement.coverage[c.class] ?? 0) >= c.from);
    if (own) return { terrain: terrainOfClass.get(own.class) ?? base, dominant, reason: "character" };
  }
  if (inCenter && !rules.center.notOver.includes(base)) {
    return { terrain: "center", dominant, reason: "center" };
  }

  if (measurement.mountainPoints >= rules.mountains.minPoints && !rules.mountains.notOver.includes(base)) {
    return { terrain: "mountains", dominant, reason: "mountains" };
  }

  if (!mapped && near(rules.settlement.placeRadiusMeters)) {
    return { terrain: rules.settlement.terrain, dominant, reason: "settlement" };
  }

  return { terrain: base, dominant, reason: mapped ? "dominant" : "fallback" };
}

/** Place types (city, town, village...) whose distance the classifier needs, with the search radius. */
export function placeSearch(config: TerrainConfig): { types: string[]; radiusMeters: number } {
  const radii = { ...config.rules.settlement.placeRadiusMeters, ...config.rules.center.placeRadiusMeters };
  return { types: Object.keys(radii), radiusMeters: Math.max(0, ...Object.values(radii)) };
}
