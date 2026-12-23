import { cellsWithinRadius, isCell, latLngSchema, WORLD_CELL_RESOLUTION } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Config } from "../config";
import type { Pool } from "../db/pool";
import { mapLimit } from "../util/map-limit";
import { queryNumber } from "../util/query-number";
import { forbiddenShapes, placeInCell } from "./forbidden";
import { currentPeriod, getObjectsAround } from "./generation";
import { loadObjectsConfig } from "./objects-config";
import { getCellTerrain } from "./terrain";

const MAX_RADIUS_METERS = 1000;
/**
 * Highest period the Lab may ask for. Far beyond any real one (periods last hours), but low enough
 * that the period fits the integer column and its end is still a valid date.
 */
const MAX_DEV_PERIOD = 1_000_000;

const areaQuerySchema = latLngSchema.extend({
  lat: queryNumber(z.number().min(-90).max(90)),
  lng: queryNumber(z.number().min(-180).max(180)),
  radius: queryNumber(z.number().min(0).max(MAX_RADIUS_METERS)).default("300"),
});

/**
 * GET /world/cells/:cell — terrain of one world cell.
 * GET /world/terrain?lat&lng&radius — terrain of the cells around a point (radius up to 1 km).
 * Terrain is public map knowledge, so these need no login.
 * GET /dev/world/forbidden?lat&lng&radius — dev only: forbidden shapes and sample placements, for the Lab.
 * GET /dev/world/objects?lat&lng&radius&period — dev only: every generated object around a point.
 *   Players will only ever see their N nearest objects (issue M7); listing everything is a Lab tool.
 */
export function registerWorldRoutes(app: FastifyInstance, config: Config, pool: Pool): void {
  app.get<{ Params: { cell: string } }>("/world/cells/:cell", async (request, reply) => {
    const { cell } = request.params;
    if (!isCell(cell, WORLD_CELL_RESOLUTION)) {
      reply.code(400);
      return { error: "invalid_cell", message: `Expected an H3 cell at resolution ${WORLD_CELL_RESOLUTION}.` };
    }
    return getCellTerrain(pool, cell);
  });

  app.get("/world/terrain", async (request, reply) => {
    const parsed = areaQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      reply.code(400);
      return { error: "invalid_query", message: parsed.error.issues.map((i) => `${i.path}: ${i.message}`).join("; ") };
    }
    const { lat, lng, radius } = parsed.data;
    const cells = cellsWithinRadius({ lat, lng }, radius);
    return { cells: await mapLimit(cells, 4, (cell) => getCellTerrain(pool, cell)) };
  });

  app.get("/dev/world/forbidden", async (request, reply) => {
    if (!config.devMode) {
      reply.code(404);
      return { error: "not_found", message: "Not found" };
    }
    const parsed = areaQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      reply.code(400);
      return { error: "invalid_query", message: parsed.error.issues.map((i) => `${i.path}: ${i.message}`).join("; ") };
    }
    const { lat, lng, radius } = parsed.data;
    const cells = cellsWithinRadius({ lat, lng }, Math.min(radius, 700));
    return {
      cells: await mapLimit(cells, 4, async (cell, index) => ({
        ...(await placeInCell(pool, cell, { count: 3, seed: index + 1 })),
        shapes: await forbiddenShapes(pool, cell),
      })),
    };
  });

  app.get("/dev/world/objects", async (request, reply) => {
    if (!config.devMode) {
      reply.code(404);
      return { error: "not_found", message: "Not found" };
    }
    const parsed = areaQuerySchema
      .extend({ period: queryNumber(z.number().int().min(0).max(MAX_DEV_PERIOD)).optional() })
      .safeParse(request.query);
    if (!parsed.success) {
      reply.code(400);
      return { error: "invalid_query", message: parsed.error.issues.map((i) => `${i.path}: ${i.message}`).join("; ") };
    }
    const { lat, lng, radius } = parsed.data;
    const period = parsed.data.period ?? currentPeriod();
    const periodHours = loadObjectsConfig().config.periodHours;
    const result = await getObjectsAround(pool, { lat, lng }, Math.min(radius, 1000), period);
    return {
      period,
      currentPeriod: currentPeriod(),
      periodEndsAt: new Date((period + 1) * periodHours * 3_600_000).toISOString(),
      cells: result.cells.map((c) => ({
        cell: c.cell,
        terrain: c.terrain,
        allowedShare: c.allowedShare,
        count: c.objects.length,
      })),
      objects: result.objects,
    };
  });
}
