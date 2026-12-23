import type { FastifyInstance } from "fastify";
import type { Pool } from "../db/pool";
import { listPlayerCreatures, refreshPlayerCreatures } from "./creatures";
import { ensureSeasonResults } from "./winners";

/**
 * Approved player creatures, for the client to name and draw them (content creatures ship with the web app).
 * Removed ones stay listed: players may still own cards of them.
 */
export function registerPlayerCreatureRoutes(app: FastifyInstance, pool: Pool): void {
  app.get("/creatures/player", async () => {
    // Lazy season results: the first look after voting ends decides the winners.
    if ((await ensureSeasonResults(pool)).length > 0) await refreshPlayerCreatures(pool);
    return {
      creatures: listPlayerCreatures().map((p) => ({ ...p.creature, status: p.status, winner: p.winner })),
    };
  });
}
