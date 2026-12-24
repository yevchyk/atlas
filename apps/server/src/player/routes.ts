import { idSchema, problemReportSchema } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireRole } from "../auth/roles";
import type { Pool } from "../db/pool";
import { listReports, markReport, saveReport } from "./reports";
import { claimStep, getSteps, StepError } from "./steps";

const unauthorized = { error: "unauthorized", message: "Потрібно увійти." };
const reportId = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);

/**
 * GET /steps — first steps with their rewards, and my level.
 * POST /steps/:id/claim — take the reward of a step that is done.
 * POST /reports {text, screen, device} — tell about a problem.
 * GET /admin/reports, PUT /admin/reports/:id {done} — read them, for admins.
 */
export function registerPlayerRoutes(app: FastifyInstance, pool: Pool): void {
  app.get("/steps", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    return getSteps(pool, request.player.id);
  });

  app.post<{ Params: { id: string } }>("/steps/:id/claim", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    try {
      const id = idSchema.safeParse(request.params.id);
      if (!id.success) throw new StepError("unknown_step", "Такого кроку немає.");
      return await claimStep(pool, request.player.id, id.data);
    } catch (error) {
      if (!(error instanceof StepError)) throw error;
      return reply.code(error.code === "unknown_step" ? 404 : 409).send({ error: error.code, message: error.message });
    }
  });

  app.post("/reports", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const body = problemReportSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: "invalid_input", message: "Опиши проблему кількома словами." });
    }
    if (!(await saveReport(pool, request.player.id, body.data))) {
      return reply.code(429).send({ error: "too_many", message: "На сьогодні досить. Напиши завтра." });
    }
    return reply.code(201).send({ ok: true });
  });

  app.get("/admin/reports", async (request, reply) => {
    if (!requireRole(request, reply, "admin")) return reply;
    return { reports: await listReports(pool) };
  });

  app.put<{ Params: { id: string } }>("/admin/reports/:id", async (request, reply) => {
    if (!requireRole(request, reply, "admin")) return reply;
    const id = reportId.safeParse(request.params.id);
    const body = z.object({ done: z.boolean() }).safeParse(request.body);
    if (!id.success || !body.success)
      return reply.code(400).send({ error: "invalid_input", message: "Потрібне done." });
    if (!(await markReport(pool, id.data, body.data.done))) {
      return reply.code(404).send({ error: "not_found", message: "Такого повідомлення немає." });
    }
    return { ok: true };
  });
}
