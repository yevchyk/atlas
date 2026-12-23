import { creatureDraftSchema } from "@atlas/shared";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { requireRole } from "../auth/roles";
import type { Pool } from "../db/pool";
import { loadUgcRules } from "./config";
import {
  createDraft,
  listMine,
  type ScreenSubmission,
  SubmissionError,
  submissionsThisWeek,
  submit,
  updateDraft,
  withdraw,
} from "./submissions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const bodySchema = z.object({ draft: creatureDraftSchema, artId: z.string().regex(UUID).nullable().default(null) });
const submitSchema = z.object({ acceptTerms: z.string().optional() });

const statusOf: Record<SubmissionError["code"], number> = {
  not_found: 404,
  not_editable: 409,
  too_many_drafts: 429,
  invalid_art: 400,
  invalid_draft: 400,
  terms_required: 400,
  weekly_limit: 429,
};

async function handle<T>(reply: FastifyReply, run: () => Promise<T>, okCode = 200) {
  try {
    return reply.code(okCode).send(await run());
  } catch (error) {
    if (error instanceof SubmissionError) {
      return reply
        .code(statusOf[error.code])
        .send({ error: error.code, message: error.message, problems: error.problems });
    }
    throw error;
  }
}

/** Player card submissions: drafts, submit, withdraw, the author's list. */
export function registerSubmissionRoutes(app: FastifyInstance, pool: Pool, screen?: ScreenSubmission): void {
  const rules = loadUgcRules();

  app.get("/ugc/rules", async () => ({
    terms: rules.terms,
    submissionsPerWeek: rules.submissionsPerWeek,
  }));

  app.get("/ugc/submissions/mine", async (request, reply) => {
    const player = requireRole(request, reply, "player");
    if (!player) return reply;
    const used = await submissionsThisWeek(pool, player.id);
    return {
      submissions: await listMine(pool, player.id),
      week: { used, limit: rules.submissionsPerWeek },
    };
  });

  app.post("/ugc/submissions", async (request, reply) => {
    const player = requireRole(request, reply, "player");
    if (!player) return reply;
    const parsed = bodySchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Невірна чернетка." });
    return handle(
      reply,
      async () => ({ submission: await createDraft(pool, player.id, parsed.data.draft, parsed.data.artId) }),
      201,
    );
  });

  app.put<{ Params: { id: string } }>("/ugc/submissions/:id", async (request, reply) => {
    const player = requireRole(request, reply, "player");
    if (!player) return reply;
    if (!UUID.test(request.params.id)) return reply.code(404).send({ error: "not_found", message: "Заявки немає." });
    const parsed = bodySchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Невірна чернетка." });
    const { draft, artId } = parsed.data;
    return handle(reply, async () => ({
      submission: await updateDraft(pool, player.id, request.params.id, draft, artId),
    }));
  });

  app.post<{ Params: { id: string } }>("/ugc/submissions/:id/submit", async (request, reply) => {
    const player = requireRole(request, reply, "player");
    if (!player) return reply;
    if (!UUID.test(request.params.id)) return reply.code(404).send({ error: "not_found", message: "Заявки немає." });
    const parsed = submitSchema.safeParse(request.body ?? {});
    const accepted = parsed.success ? parsed.data.acceptTerms : undefined;
    return handle(reply, async () => ({
      submission: await submit(pool, player.id, request.params.id, accepted, screen),
    }));
  });

  app.post<{ Params: { id: string } }>("/ugc/submissions/:id/withdraw", async (request, reply) => {
    const player = requireRole(request, reply, "player");
    if (!player) return reply;
    if (!UUID.test(request.params.id)) return reply.code(404).send({ error: "not_found", message: "Заявки немає." });
    return handle(reply, async () => ({ submission: await withdraw(pool, player.id, request.params.id) }));
  });
}
