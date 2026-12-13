import type { FastifyInstance } from "fastify";
import { listPlayerCreatures } from "./creatures";

/**
 * Approved player creatures, for the client to name and draw them (content creatures ship with the web app).
 * Removed ones stay listed: players may still own cards of them.
 */
export function registerPlayerCreatureRoutes(app: FastifyInstance): void {
  app.get("/creatures/player", async () => ({
    creatures: listPlayerCreatures().map((p) => ({ ...p.creature, status: p.status })),
  }));
}
