import { z } from "zod";
import { tagMatchSchema } from "./terrain";

/**
 * Forbidden zones: where the game never places points, outposts or monsters.
 * The list is data (content/world/forbidden.json); the server turns it into PostGIS queries.
 */
export const osmSourceSchema = z.enum(["area", "line", "point"]);
export type OsmSource = z.infer<typeof osmSourceSchema>;

export const forbiddenZoneSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_]*$/),
  name: z.string().min(1),
  sources: z.array(osmSourceSchema).min(1),
  match: z.array(tagMatchSchema).min(1),
  bufferMeters: z.number().min(0).max(1000),
  /** What a player hears when a castle cannot stand here. Without it the reason is not told: an army base. */
  here: z.string().min(1).optional(),
});
export type ForbiddenZone = z.infer<typeof forbiddenZoneSchema>;

export const forbiddenConfigSchema = z
  .object({
    note: z.string().optional(),
    zones: z.array(forbiddenZoneSchema).min(1),
  })
  .superRefine((config, ctx) => {
    const ids = config.zones.map((z) => z.id);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: "custom", message: "zone ids must be unique", path: ["zones"] });
    }
    config.zones.forEach((zone, i) => {
      if (zone.sources.includes("point") && zone.bufferMeters === 0) {
        ctx.addIssue({ code: "custom", message: "a point zone needs bufferMeters > 0", path: ["zones", i] });
      }
    });
  });
export type ForbiddenConfig = z.infer<typeof forbiddenConfigSchema>;

/** Zones that must exist: the categories the owner asked for. Removing one fails the content test. */
export const requiredForbiddenZones = [
  "military",
  "railway",
  "motorway",
  "water",
  "private",
  "cemetery",
  "memorial",
] as const;
