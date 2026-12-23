import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { requireRole } from "../auth/roles";
import type { Pool } from "../db/pool";
import { refreshPlayerCreatures } from "./creatures";
import { decideReports, ReportError, reportCard, reportedCards, reportReasons } from "./reports";

const ID = /^ugc-[0-9a-f]{12}$/;
const reportSchema = z.object({
  reason: z.enum(reportReasons),
  text: z.string().trim().max(500).optional(),
});

const statusOf: Record<ReportError["code"], number> = {
  not_found: 404,
  own_card: 400,
  already_reported: 409,
  too_many: 429,
  already_decided: 409,
};

/** Complaints about player cards: players report, moderators keep or remove. */
export function registerReportRoutes(app: FastifyInstance, pool: Pool): void {
  const fail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof ReportError) {
      return reply.code(statusOf[error.code]).send({ error: error.code, message: error.message });
    }
    throw error;
  };

  app.post<{ Params: { id: string } }>("/ugc/cards/:id/report", async (request, reply) => {
    const player = requireRole(request, reply, "player");
    if (!player) return reply;
    if (!ID.test(request.params.id))
      return reply.code(404).send({ error: "not_found", message: "Такої картки немає." });
    const parsed = reportSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Вибери причину скарги." });
    try {
      const result = await reportCard(pool, player.id, request.params.id, parsed.data.reason, parsed.data.text || null);
      if (result.hidden) await refreshPlayerCreatures(pool);
      return reply.code(201).send({ ok: true });
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get("/moderation/reports", async (request, reply) => {
    if (!requireRole(request, reply, "moderator")) return reply;
    return { cards: await reportedCards(pool) };
  });

  for (const decision of ["keep", "remove"] as const) {
    app.post<{ Params: { id: string } }>(`/moderation/cards/:id/${decision}`, async (request, reply) => {
      const moderator = requireRole(request, reply, "moderator");
      if (!moderator) return reply;
      if (!ID.test(request.params.id))
        return reply.code(404).send({ error: "not_found", message: "Такої картки немає." });
      try {
        await decideReports(pool, moderator.id, request.params.id, decision);
        await refreshPlayerCreatures(pool);
        return { ok: true };
      } catch (error) {
        return fail(reply, error);
      }
    });
  }
}
