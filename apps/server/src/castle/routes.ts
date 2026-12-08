import { latLngSchema } from "@atlas/shared";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { Pool } from "../db/pool";
import { loadCastleRules } from "./config";
import { CastleError, castlesNear, getCastle, placeCastle, relocateCastle } from "./service";

const point = {
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
};
const placeSchema = latLngSchema.extend({ ...point, faction: z.string().min(1) });
const relocateSchema = latLngSchema.extend(point);
const nearSchema = latLngSchema.extend({ ...point, radius: z.coerce.number().positive().max(5000).default(2000) });

const statusOf: Record<CastleError["code"], number> = {
  location_required: 409,
  too_far: 403,
  forbidden_zone: 409,
  too_close: 409,
  castle_exists: 409,
  no_castle: 404,
  relocate_cooldown: 409,
  unknown_faction: 400,
};

function sendError(reply: FastifyReply, error: unknown) {
  if (error instanceof CastleError) {
    return reply
      .code(statusOf[error.code])
      .send({ error: error.code, message: error.message, ...(error.details as object | undefined) });
  }
  throw error;
}

/**
 * GET /castle — my castle (null if none) and the factions a new castle can take.
 * POST /castle {lat, lng, faction} — place it where I stand.
 * POST /castle/relocate {lat, lng} — move it where I stand (rarely).
 * GET /castles?lat&lng&radius — castles around, at their public points (never an owner's address).
 */
export function registerCastleRoutes(app: FastifyInstance, pool: Pool): void {
  app.get("/castle", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    return { castle: await getCastle(pool, request.player.id), factions: loadCastleRules().factions };
  });

  app.post("/castle", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = placeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_input", message: "Потрібні lat, lng і faction." });
    }
    try {
      const { faction, ...at } = parsed.data;
      return reply.code(201).send({ castle: await placeCastle(pool, request.player.id, at, faction) });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/castle/relocate", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = relocateSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Потрібні lat і lng." });
    try {
      return { castle: await relocateCastle(pool, request.player.id, parsed.data) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/castles", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = nearSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Потрібні lat і lng." });
    const { radius, ...at } = parsed.data;
    return { castles: await castlesNear(pool, request.player.id, at, radius) };
  });
}
