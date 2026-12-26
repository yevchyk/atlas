import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "../db/pool";
import { challengeGuard, lookAtSight, newsOfGuards, standGuard } from "./guards";
import { attackSchema, invalid, sendError, unauthorized } from "./routes";
import { replyOf } from "./service";
import type { TileSource } from "./tiles";

/** The name of a sight and where it is. It never stands in a path: paths are written into logs. */
const sight = z.string().min(5).max(200);
const lookQuery = z.object({ id: sight });
const standSchema = z.object({ sight }).strict();
const battleSchema = attackSchema.extend({ sight }).strict();
const unknown = invalid("Невідоме місце.");

/**
 * GET /guards — sights around me where the guard is not as it would be by itself, as the city knows it.
 * GET /guards/sight?id — who stands at a sight, and what I can do about it.
 * POST /guards/stand {sight} — stand where nobody does, or make the guard of my nation stronger.
 * POST /guards/battle {sight, squads, leader?} — call out somebody else's guard; nobody falls for good.
 */
export function registerGuardRoutes(app: FastifyInstance, pool: Pool, tiles: TileSource): void {
  const log = (msg: string) => app.log.warn(msg);

  app.get("/guards", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    return { guards: await newsOfGuards(pool, request.player.id) };
  });

  app.get("/guards/sight", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const query = lookQuery.safeParse(request.query);
    if (!query.success) return reply.code(400).send(unknown);
    try {
      return { sight: await lookAtSight(pool, tiles, request.player.id, query.data.id) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/guards/stand", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const body = standSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send(unknown);
    try {
      return await standGuard(pool, tiles, request.player.id, body.data.sight);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/guards/battle", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const body = battleSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send(invalid("Битву не почати: перевір загони."));
    const { sight: id, ...attack } = body.data;
    try {
      const row = await challengeGuard(pool, tiles, request.player.id, id, attack, { log });
      return reply.code(201).send({ battle: replyOf(row) });
    } catch (error) {
      return sendError(reply, error);
    }
  });
}
