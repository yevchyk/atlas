import { forgedFighterSchema, idSchema, isCell, type Places, playerNationSchema, type SlotSquad } from "@atlas/shared";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { requireRole } from "../auth/roles";
import type { Pool } from "../db/pool";
import { ArmyError, armyStatusOf } from "./errors";
import { listForged, retireForged, saveForged } from "./forge";
import { makeBlueprint, moveHouse, raiseOwnDwelling, takeFighters } from "./houses";
import { breakUpBand, chooseNation, getArmy, meetWild, placeSquads, releaseSquad, wildAround } from "./service";

const params = z.object({ id: idSchema });
const bandParams = z.object({ id: z.string().uuid() });
const nationBody = z.object({ nation: playerNationSchema });
const raiseBody = z.object({ level: z.number().int().min(1).max(10) });
const placeBody = z.object({ stands: z.boolean(), instead: idSchema.optional() });
const blueprintBody = z.object({ troop: idSchema });
const squad = z
  .object({ troop: idSchema, count: z.number().int().min(1).max(100_000), band: z.string().uuid().optional() })
  .strict();
const holder = z.string().min(1).max(64);
const placesBody = z.object({ places: z.record(holder, z.array(squad).max(24)) });
const releaseBody = squad.extend({ holder });
const wildBody = z.object({
  cell: z.string().refine((c) => isCell(c), "not a cell"),
});

/** A figure with a painted texture is heavier than everything else the game receives. */
const FIGHTER_BYTES = 2_000_000;

export function sendArmyError(reply: FastifyReply, error: unknown) {
  if (!(error instanceof ArmyError)) throw error;
  return reply.code(armyStatusOf[error.code]).send({ error: error.code, message: error.message, ...error.details });
}

const unauthorized = { error: "unauthorized", message: "Потрібно увійти." };
const invalid = (message: string) => ({ error: "invalid_input", message });

/**
 * GET /army — my nation, fighters and buildings.
 * PUT /army/nation {nation} — choose the nation; the first choice brings the starting army.
 * POST /army/dwellings/:id/raise {level} — build it (level 1) or raise it.
 * POST /army/dwellings/:id/take — fighters who have gathered there join my army.
 * PUT /army/dwellings/:id/place {stands, instead?} — it moves to the archive, or to a place in the castle.
 * POST /army/blueprints {troop} — a full squad stays in the house it will build: its blueprint is mine.
 * PUT /army/slots {places} — who stands with which hero and in the castle.
 * POST /army/slots/release {holder, troop, count, band?} — a squad goes its own way, for good.
 * DELETE /army/bands/:id — a squad with a name breaks up, its fighters stay in the army.
 * GET /army/wild — who waits on the map around me. POST /army/wild {cell} — call them, standing there.
 * GET /fighters — fighters made in the forge: everybody sees them on the field.
 * PUT /admin/fighters/:id, DELETE /admin/fighters/:id — the forge itself, for admins only.
 */
export function registerArmyRoutes(app: FastifyInstance, pool: Pool): void {
  app.get("/army", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    return getArmy(pool, request.player.id);
  });

  app.put("/army/nation", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const body = nationBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send(invalid("Такої сторони немає."));
    try {
      return await chooseNation(pool, request.player.id, body.data.nation);
    } catch (error) {
      return sendArmyError(reply, error);
    }
  });

  app.post("/army/dwellings/:id/raise", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const [path, body] = [params.safeParse(request.params), raiseBody.safeParse(request.body)];
    if (!path.success || !body.success) return reply.code(400).send(invalid("Потрібні будівля й рівень."));
    try {
      return await raiseOwnDwelling(pool, request.player.id, path.data.id, body.data.level);
    } catch (error) {
      return sendArmyError(reply, error);
    }
  });

  app.post("/army/dwellings/:id/take", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const path = params.safeParse(request.params);
    if (!path.success) return reply.code(400).send(invalid("Потрібна будівля."));
    try {
      return await takeFighters(pool, request.player.id, path.data.id);
    } catch (error) {
      return sendArmyError(reply, error);
    }
  });

  app.put("/army/dwellings/:id/place", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const [path, body] = [params.safeParse(request.params), placeBody.safeParse(request.body)];
    if (!path.success || !body.success) return reply.code(400).send(invalid("Потрібно, яка будівля й куди."));
    try {
      return await moveHouse(pool, request.player.id, path.data.id, body.data);
    } catch (error) {
      return sendArmyError(reply, error);
    }
  });

  app.post("/army/blueprints", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const body = blueprintBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send(invalid("Потрібно, хто робить креслення."));
    try {
      return await makeBlueprint(pool, request.player.id, body.data.troop);
    } catch (error) {
      return sendArmyError(reply, error);
    }
  });

  app.put("/army/slots", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const body = placesBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send(invalid("Потрібно, хто де стоїть."));
    try {
      return await placeSquads(pool, request.player.id, body.data.places as Places);
    } catch (error) {
      return sendArmyError(reply, error);
    }
  });

  app.post("/army/slots/release", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const body = releaseBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send(invalid("Потрібен загін."));
    try {
      return await releaseSquad(pool, request.player.id, body.data as SlotSquad & { holder: string });
    } catch (error) {
      return sendArmyError(reply, error);
    }
  });

  app.delete("/army/bands/:id", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const path = bandParams.safeParse(request.params);
    if (!path.success) return reply.code(400).send(invalid("Потрібен загін."));
    try {
      return await breakUpBand(pool, request.player.id, path.data.id);
    } catch (error) {
      return sendArmyError(reply, error);
    }
  });

  app.get("/army/wild", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    return wildAround(pool, request.player.id);
  });

  app.post("/army/wild", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const body = wildBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send(invalid("Потрібна клітинка мапи."));
    try {
      return await meetWild(pool, request.player.id, body.data.cell);
    } catch (error) {
      return sendArmyError(reply, error);
    }
  });

  app.get("/fighters", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    return { fighters: await listForged(pool) };
  });

  app.put("/admin/fighters/:id", { bodyLimit: FIGHTER_BYTES }, async (request, reply) => {
    const admin = requireRole(request, reply, "admin");
    if (!admin) return reply;
    const [path, body] = [params.safeParse(request.params), forgedFighterSchema.safeParse(request.body)];
    if (!path.success || !body.success || body.data.recipe.id !== path.data.id) {
      const issue = body.success ? undefined : body.error.issues[0];
      return reply.code(400).send({
        ...invalid("Кузня надіслала неправильного бійця."),
        ...(issue ? { at: issue.path.join("."), why: issue.message } : {}),
      });
    }
    try {
      await saveForged(pool, admin.id, body.data);
      return { fighters: await listForged(pool) };
    } catch (error) {
      return sendArmyError(reply, error);
    }
  });

  app.delete("/admin/fighters/:id", async (request, reply) => {
    if (!requireRole(request, reply, "admin")) return reply;
    const path = params.safeParse(request.params);
    if (!path.success) return reply.code(400).send(invalid("Потрібен боєць."));
    try {
      await retireForged(pool, path.data.id);
      return { fighters: await listForged(pool) };
    } catch (error) {
      return sendArmyError(reply, error);
    }
  });
}
