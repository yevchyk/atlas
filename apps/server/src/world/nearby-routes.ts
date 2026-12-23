import { cellOf, cellSteps, latLngSchema } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "../db/pool";
import { getPlayerCell } from "../location/store";
import { queryNumber } from "../util/query-number";
import { getNearby } from "./nearby";
import { loadNearbyConfig } from "./nearby-config";

const querySchema = latLngSchema.extend({
  lat: queryNumber(z.number().min(-90).max(90)),
  lng: queryNumber(z.number().min(-180).max(180)),
});

/** gridDistance throws for cells too far apart to measure; that is a mismatch too. */
function withinSteps(a: string, b: string, max: number): boolean {
  try {
    return cellSteps(a, b) <= max;
  } catch {
    return false;
  }
}

/**
 * GET /world/nearby?lat&lng — the objects the logged-in player sees (at most N).
 * The position must agree with the cell the player last reported through POST /location
 * (fresh and within a couple of cells): the server trusts its own record, not the query.
 */
export function registerNearbyRoutes(app: FastifyInstance, pool: Pool): void {
  app.get("/world/nearby", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = querySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_query", message: "Потрібні lat і lng." });
    }
    const point = { lat: parsed.data.lat, lng: parsed.data.lng };
    const config = loadNearbyConfig();
    const stored = await getPlayerCell(pool, request.player.id);
    const ageMinutes = stored ? (Date.now() - stored.updatedAt.getTime()) / 60_000 : Number.POSITIVE_INFINITY;
    if (!stored || ageMinutes > config.location.maxAgeMinutes) {
      return reply
        .code(409)
        .send({ error: "location_required", message: "Спершу надішли своє місцезнаходження (POST /location)." });
    }
    if (!withinSteps(stored.cell, cellOf(point), config.location.maxCellSteps)) {
      return reply
        .code(409)
        .send({ error: "location_mismatch", message: "Позиція не збігається з останньою надісланою." });
    }
    return getNearby(pool, request.player.id, point);
  });
}
