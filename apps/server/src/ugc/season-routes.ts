import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { requireRole } from "../auth/roles";
import type { Pool } from "../db/pool";
import { refreshPlayerCreatures } from "./creatures";
import { seasonView, unvote, VoteError, vote } from "./seasons";
import { ensureSeasonResults } from "./winners";

const statusOf: Record<VoteError["code"], number> = {
  no_voting: 409,
  not_in_season: 404,
  own_card: 400,
  level_too_low: 403,
  no_votes_left: 409,
  not_found: 404,
};
const voteSchema = z.object({ creatureId: z.string().regex(/^ugc-[0-9a-f]{12}$/) });

/** The season contest for player cards. */
export function registerSeasonRoutes(app: FastifyInstance, pool: Pool): void {
  const run = async (reply: FastifyReply, action: () => Promise<void>) => {
    try {
      await action();
      return { ok: true };
    } catch (error) {
      if (error instanceof VoteError)
        return reply.code(statusOf[error.code]).send({ error: error.code, message: error.message });
      throw error;
    }
  };

  app.get("/ugc/season/current", async (request) => {
    if ((await ensureSeasonResults(pool)).length > 0) await refreshPlayerCreatures(pool);
    return { season: await seasonView(pool, request.player?.id ?? null) };
  });

  app.post("/ugc/season/vote", async (request, reply) => {
    const player = requireRole(request, reply, "player");
    if (!player) return reply;
    const parsed = voteSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Невідома картка." });
    return run(reply, () => vote(pool, player.id, parsed.data.creatureId));
  });

  app.delete<{ Params: { id: string } }>("/ugc/season/vote/:id", async (request, reply) => {
    const player = requireRole(request, reply, "player");
    if (!player) return reply;
    return run(reply, () => unvote(pool, player.id, request.params.id));
  });
}
