import { cellsWithinRadius, isCell, latLngSchema, WORLD_CELL_RESOLUTION } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Config } from "../config";
import type { Pool } from "../db/pool";
import { forbiddenShapes, placeInCell } from "./forbidden";
import { getCellTerrain } from "./terrain";

const MAX_RADIUS_METERS = 1000;

const areaQuerySchema = latLngSchema.extend({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  radius: z.coerce.number().min(0).max(MAX_RADIUS_METERS).default(300),
});

/** Runs `fn` over items with at most `limit` in flight, keeping order. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index] as T, index);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * GET /world/cells/:cell — terrain of one world cell.
 * GET /world/terrain?lat&lng&radius — terrain of the cells around a point (radius up to 1 km).
 * Terrain is public map knowledge, so these need no login.
 * GET /dev/world/forbidden?lat&lng&radius — dev only: forbidden shapes and sample placements, for the Lab.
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
}
