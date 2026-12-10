import type { FastifyInstance } from "fastify";
import type { Config } from "../config";
import type { Pool } from "../db/pool";
import { clearObject, getLair } from "./lairs";

/**
 * GET /world/lairs/:id — a lair's garrison right now (what you would fight).
 * POST /dev/world/lairs/:id/clear — dev only: mark it cleared, to see it vanish without a battle.
 */
export function registerLairRoutes(app: FastifyInstance, config: Config, pool: Pool): void {
  app.get<{ Params: { id: string } }>("/world/lairs/:id", async (request, reply) => {
    const lair = await getLair(pool, request.params.id);
    if (!lair) return reply.code(404).send({ error: "not_found", message: "Такого лігва немає." });
    return { lair };
  });

  app.post<{ Params: { id: string } }>("/dev/world/lairs/:id/clear", async (request, reply) => {
    if (!config.devMode) return reply.code(404).send({ error: "not_found", message: "Not found" });
    const lair = await getLair(pool, request.params.id);
    if (!lair) return reply.code(404).send({ error: "not_found", message: "Такого лігва немає." });
    return { cleared: await clearObject(pool, lair.id, request.player?.id ?? null) };
  });
}
