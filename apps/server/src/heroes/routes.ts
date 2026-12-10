import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { Pool } from "../db/pool";
import { loadHeroConfig } from "./config";
import { HeroError, listHeroes, playerBattleLimit, promoteHero, returnHero } from "./service";

const statusOf: Record<HeroError["code"], number> = {
  not_your_card: 404,
  not_permanent: 409,
  card_busy: 409,
  already_hero: 409,
  too_many_heroes: 409,
  not_a_hero: 404,
  hero_busy: 409,
  return_cooldown: 409,
  nomad_cooldown: 409,
  no_free_hero: 409,
};

function sendError(reply: FastifyReply, error: unknown) {
  if (error instanceof HeroError) {
    return reply
      .code(statusOf[error.code])
      .send({ error: error.code, message: error.message, ...(error.details as object | undefined) });
  }
  throw error;
}

const promoteSchema = z.object({ cardId: z.string().uuid() });

/**
 * GET /heroes — my heroes, how many I may have and how many battles I may run at once.
 * POST /heroes {cardId} — make a permanent card a hero (it leaves the squad).
 * POST /heroes/:cardId/return — send a hero back to the cards, after the pause.
 */
export function registerHeroRoutes(app: FastifyInstance, pool: Pool): void {
  app.get("/heroes", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    return {
      heroes: await listHeroes(pool, request.player.id),
      maxHeroes: loadHeroConfig().maxHeroes,
      battleLimit: await playerBattleLimit(pool, request.player.id),
    };
  });

  app.post("/heroes", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = promoteSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Потрібен cardId." });
    try {
      return reply.code(201).send({ hero: await promoteHero(pool, request.player.id, parsed.data.cardId) });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post<{ Params: { cardId: string } }>("/heroes/:cardId/return", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    if (!z.string().uuid().safeParse(request.params.cardId).success) {
      return reply.code(404).send({ error: "not_a_hero", message: "Ця картка не герой." });
    }
    try {
      await returnHero(pool, request.player.id, request.params.cardId);
      return { heroes: await listHeroes(pool, request.player.id) };
    } catch (error) {
      return sendError(reply, error);
    }
  });
}
