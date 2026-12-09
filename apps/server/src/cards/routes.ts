import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Config } from "../config";
import type { Pool } from "../db/pool";
import { CardError, getSquad, grantCard, healCard, listCards, setSquad } from "./service";

export const squadSchema = z.object({
  slots: z
    .array(z.object({ cardId: z.string().uuid(), row: z.enum(["front", "back"]), slot: z.number().int() }))
    .max(6),
});

const grantSchema = z.object({
  creature: z.string().min(1),
  temporary: z.boolean().default(false),
  count: z.number().int().min(1).max(500).optional(),
});

/**
 * GET /cards — my cards (a new player gets the starter set on first look).
 * GET /squad, PUT /squad {slots} — the squad I take into battle.
 * POST /cards/:id/heal — heal all wounded creatures of a permanent card at once, for resources.
 * POST /dev/cards/grant — dev only: give myself a card to try things in the Lab.
 */
export function registerCardRoutes(app: FastifyInstance, config: Config, pool: Pool): void {
  app.get("/cards", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    return { cards: await listCards(pool, request.player.id) };
  });

  app.post<{ Params: { id: string } }>("/cards/:id/heal", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    if (!z.string().uuid().safeParse(request.params.id).success) {
      return reply.code(404).send({ error: "not_your_card", message: "Такої картки немає." });
    }
    try {
      return { card: await healCard(pool, request.player.id, request.params.id) };
    } catch (error) {
      if (error instanceof CardError) {
        const status = error.code === "not_your_card" ? 404 : 409;
        return reply.code(status).send({ error: error.code, message: error.message, problems: error.problems });
      }
      throw error;
    }
  });

  app.get("/squad", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    return getSquad(pool, request.player.id);
  });

  app.put("/squad", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = squadSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Неправильний загін." });
    try {
      return { slots: await setSquad(pool, request.player.id, parsed.data.slots) };
    } catch (error) {
      if (error instanceof CardError) {
        return reply.code(409).send({ error: error.code, message: error.message, problems: error.problems });
      }
      throw error;
    }
  });

  app.post("/dev/cards/grant", async (request, reply) => {
    if (!config.devMode) return reply.code(404).send({ error: "not_found", message: "Not found" });
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = grantSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Неправильна картка." });
    try {
      const { creature, temporary, count } = parsed.data;
      return { card: await grantCard(pool, request.player.id, creature, temporary ? "temporary" : "permanent", count) };
    } catch (error) {
      if (error instanceof CardError) return reply.code(400).send({ error: error.code, message: error.message });
      throw error;
    }
  });
}
