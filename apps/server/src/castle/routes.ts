import { resourceIdSchema } from "@atlas/shared";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { squadSchema } from "../cards/routes";
import { CardError } from "../cards/service";
import type { Pool } from "../db/pool";
import { numeric, pointFields } from "../util/numeric";
import { RateLimit } from "../util/rate-limit";
import {
  BuildingError,
  cancelBuilding,
  collectCastleIncome,
  getCastleBuildings,
  recruitCard,
  repairBuilding,
  startBuilding,
  tradeAtMarket,
} from "./buildings";
import { loadCastleRules } from "./config";
import { countStamps, getDecor, putDecor } from "./decor";
import { getGarrison, setGarrison } from "./garrison";
import { nameCastle } from "./names";
import { CastleError, castleSites, castlesNear, getCastle, placeCastle, relocateCastle } from "./service";
import { getHost, getYard, leavePresent } from "./visits";

const relocateSchema = z.object({ ...pointFields, site: z.object(pointFields).optional() });
const placeSchema = relocateSchema.extend({ faction: z.string().min(1).optional() });
const sitesSchema = z.object(pointFields);
const nearSchema = z.object({ ...pointFields, radius: numeric(z.number().positive().max(5000).default(2000)) });

const statusOf: Record<CastleError["code"], number> = {
  location_required: 409,
  too_far: 403,
  forbidden_zone: 409,
  too_close: 409,
  site_gone: 409,
  castle_exists: 409,
  no_castle: 404,
  relocate_cooldown: 409,
  besieged: 409,
  no_nation: 409,
  unknown_faction: 400,
  no_name: 400,
  no_thing: 404,
  not_earned: 409,
  own_castle: 409,
  already_greeted: 409,
};

const buildingStatusOf: Record<BuildingError["code"], number> = {
  unknown_building: 404,
  max_level: 409,
  requirements: 409,
  busy: 409,
  already_building: 409,
  insufficient_resources: 409,
  not_building: 409,
  not_recruitable: 409,
  none_available: 409,
  no_market: 409,
  too_little: 409,
  not_damaged: 409,
};

const recruitSchema = z.object({ creature: z.string().regex(/^[a-z0-9-]{1,64}$/) });
const marketSchema = z
  .object({
    give: resourceIdSchema,
    amount: z.number().int().positive().max(1_000_000),
    take: resourceIdSchema,
    requestId: z.string().min(8).max(64).optional(),
  })
  .refine((trade) => trade.give !== trade.take, "give and take must differ");

const nameSchema = z.object({ name: z.string().max(40) });
const decorSchema = z.object({
  thing: z.string().regex(/^[a-z0-9-]{1,64}$/),
  place: z.number().int().min(0).max(11).nullable(),
});

const stampsSchema = z.object({ count: z.number().int().min(0).max(5000) });
const presentSchema = z.object({ present: decorSchema.shape.thing });

const buildingParams = z.object({ id: z.string().regex(/^[a-z0-9-]{1,64}$/) });
const castleParams = z.object({ id: z.string().uuid() });

function sendError(reply: FastifyReply, error: unknown) {
  if (error instanceof BuildingError) {
    return reply
      .code(buildingStatusOf[error.code])
      .send({ error: error.code, message: error.message, ...(error.details as object | undefined) });
  }
  if (error instanceof CastleError) {
    return reply
      .code(statusOf[error.code])
      .send({ error: error.code, message: error.message, ...(error.details as object | undefined) });
  }
  throw error;
}

/**
 * GET /castle — my castle (null if none) and the factions a new castle can take.
 * GET /castle/sites?lat&lng — places around where I stand to found a castle at, or to move it to.
 * POST /castle {lat, lng, site?, faction?} — place it where I stand, at one of those; without a faction it takes the
 *   one of my nation.
 * POST /castle/relocate {lat, lng, site?} — move it where I stand (rarely).
 * GET /castles?lat&lng&radius — castles around, at their public points (never an owner's address).
 * GET /castles/:id/host — who sends the link to their yard: two names, for somebody who is not a player yet.
 * GET /castles/:id/yard — somebody's yard as a guest sees it: houses, the green, the table with presents.
 * POST /castles/:id/presents {present} — leave a present on that table, once a day.
 * GET /castle/buildings — my castle's buildings: levels, what is being built, what can be built next.
 * POST /castle/buildings/:id/build — start the next level (asking twice charges once).
 * POST /castle/buildings/:id/cancel — stop it and get part of the cost back.
 * POST /castle/collect — take the castle's income into the wallet.
 * POST /castle/recruit {creature} — recruit one permanent card from the castle's dwellings.
 * POST /castle/market {give, amount, take, requestId?} — exchange resources at the castle market.
 * GET /castle/decor, PUT /castle/decor {thing, place} — things on the common of the town and what earns them.
 * PUT /castle/stamps {count} — how many stamps of sights the player's device has; the same answer as above.
 * PUT /castle/name {name} — a name made of the words in content/castle/names.json.
 * GET /castle/garrison, PUT /castle/garrison {slots} — the cards that defend the castle (issue C8).
 * POST /castle/buildings/:id/repair — repair a building damaged in a siege (issue C9).
 */
export function registerCastleRoutes(app: FastifyInstance, pool: Pool): void {
  app.get("/castle", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    return { castle: await getCastle(pool, request.player.id), factions: loadCastleRules().factions };
  });

  app.get("/castle/sites", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = sitesSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Потрібні lat і lng." });
    try {
      return await castleSites(pool, request.player.id, parsed.data);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/castle", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = placeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_input", message: "Потрібні lat і lng." });
    }
    try {
      const { faction, site, ...at } = parsed.data;
      return reply.code(201).send({ castle: await placeCastle(pool, request.player.id, at, faction, undefined, site) });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/castle/relocate", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = relocateSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Потрібні lat і lng." });
    try {
      const { site, ...at } = parsed.data;
      return { castle: await relocateCastle(pool, request.player.id, at, undefined, site) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.put("/castle/name", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = nameSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Потрібна назва." });
    try {
      await nameCastle(pool, request.player.id, parsed.data.name);
      return { castle: await getCastle(pool, request.player.id) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/castle/decor", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    try {
      return await getDecor(pool, request.player.id);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.put("/castle/decor", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = decorSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Потрібні річ і місце." });
    try {
      return await putDecor(pool, request.player.id, parsed.data);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.put("/castle/stamps", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = stampsSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Потрібне число печаток." });
    try {
      return await countStamps(pool, request.player.id, parsed.data.count);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/castle/buildings", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    try {
      return await getCastleBuildings(pool, request.player.id);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post<{ Params: { id: string } }>("/castle/buildings/:id/build", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const params = buildingParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: "unknown_building", message: "Такої будівлі немає." });
    try {
      return await startBuilding(pool, request.player.id, params.data.id);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post<{ Params: { id: string } }>("/castle/buildings/:id/repair", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const params = buildingParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: "unknown_building", message: "Такої будівлі немає." });
    try {
      return await repairBuilding(pool, request.player.id, params.data.id);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post<{ Params: { id: string } }>("/castle/buildings/:id/cancel", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const params = buildingParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: "unknown_building", message: "Такої будівлі немає." });
    try {
      return await cancelBuilding(pool, request.player.id, params.data.id);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/castle/collect", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    try {
      return await collectCastleIncome(pool, request.player.id);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/castle/recruit", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = recruitSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Потрібна creature." });
    try {
      return reply.code(201).send(await recruitCard(pool, request.player.id, parsed.data.creature));
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/castle/market", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = marketSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_input", message: "Потрібні give, amount і take (різні ресурси)." });
    }
    try {
      return await tradeAtMarket(pool, request.player.id, parsed.data);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/castle/garrison", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    try {
      return await getGarrison(pool, request.player.id);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.put("/castle/garrison", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = squadSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Потрібні slots." });
    try {
      return { slots: await setGarrison(pool, request.player.id, parsed.data.slots) };
    } catch (error) {
      if (error instanceof CardError) {
        return reply.code(409).send({ error: error.code, message: error.message, problems: error.problems });
      }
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

  // Open to those who are not in the game yet: whoever has the link knows the castle already.
  const askers = new RateLimit(60, 10 * 60_000);
  app.get("/castles/:id/host", async (request, reply) => {
    const wait = askers.hit(request.ip);
    if (wait !== null) return reply.code(429).header("retry-after", wait).send({ error: "too_many_requests" });
    const params = castleParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: "no_castle", message: "Цього замку вже немає." });
    try {
      return await getHost(pool, params.data.id);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/castles/:id/yard", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const params = castleParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: "no_castle", message: "Цього замку вже немає." });
    try {
      return await getYard(pool, request.player.id, params.data.id);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/castles/:id/presents", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const params = castleParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: "no_castle", message: "Цього замку вже немає." });
    const body = presentSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "invalid_input", message: "Який гостинець лишити?" });
    try {
      return await leavePresent(pool, request.player.id, params.data.id, body.data.present);
    } catch (error) {
      return sendError(reply, error);
    }
  });
}
