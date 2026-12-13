import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { requireRole } from "../auth/roles";
import type { Pool } from "../db/pool";
import {
  approveSubmission,
  ModerationError,
  moderationLog,
  moderationQueue,
  type OnApproved,
  rejectSubmission,
} from "./moderation";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const approveSchema = z.object({
  name: z.string().max(200).optional(),
  lore: z.string().max(4000).optional(),
});
const rejectSchema = z.object({ reason: z.string().trim().min(3).max(500) });

const statusOf: Record<ModerationError["code"], number> = {
  not_found: 404,
  already_decided: 409,
  own_submission: 403,
  invalid_edit: 400,
};

/** The moderation queue for player cards: moderators and admins only. */
export function registerModerationRoutes(
  app: FastifyInstance,
  pool: Pool,
  onApproved?: OnApproved,
  /** After a decision is committed, e.g. to reload player creatures. */
  afterDecision?: () => Promise<unknown>,
): void {
  const run = async (reply: FastifyReply, action: () => Promise<void>) => {
    try {
      await action();
      return { ok: true };
    } catch (error) {
      if (error instanceof ModerationError) {
        return reply
          .code(statusOf[error.code])
          .send({ error: error.code, message: error.message, problems: error.problems });
      }
      throw error;
    }
  };

  app.get("/moderation/queue", async (request, reply) => {
    if (!requireRole(request, reply, "moderator")) return reply;
    return { queue: await moderationQueue(pool) };
  });

  app.get<{ Params: { id: string } }>("/moderation/submissions/:id/log", async (request, reply) => {
    if (!requireRole(request, reply, "moderator")) return reply;
    if (!UUID.test(request.params.id)) return reply.code(404).send({ error: "not_found", message: "Заявки немає." });
    return { log: await moderationLog(pool, request.params.id) };
  });

  app.post<{ Params: { id: string } }>("/moderation/submissions/:id/approve", async (request, reply) => {
    const moderator = requireRole(request, reply, "moderator");
    if (!moderator) return reply;
    if (!UUID.test(request.params.id)) return reply.code(404).send({ error: "not_found", message: "Заявки немає." });
    const parsed = approveSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Невірні правки." });
    return run(reply, async () => {
      await approveSubmission(pool, moderator.id, request.params.id, parsed.data, onApproved);
      await afterDecision?.();
    });
  });

  app.post<{ Params: { id: string } }>("/moderation/submissions/:id/reject", async (request, reply) => {
    const moderator = requireRole(request, reply, "moderator");
    if (!moderator) return reply;
    if (!UUID.test(request.params.id)) return reply.code(404).send({ error: "not_found", message: "Заявки немає." });
    const parsed = rejectSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_input", message: "Напиши причину відмови (від 3 символів)." });
    }
    return run(reply, () => rejectSubmission(pool, moderator.id, request.params.id, parsed.data.reason));
  });
}
