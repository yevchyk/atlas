import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { devClockOffsetMs, gameNow, setDevClockOffset } from "../clock";
import type { Config } from "../config";
import type { Pool } from "../db/pool";
import { pointFields } from "../util/numeric";
import { collectOutpost, listOutposts, OutpostError, placeOutpost, previewOutpost, removeOutpost } from "./service";

const pointSchema = z.object(pointFields);

const statusOf: Record<OutpostError["code"], number> = {
  location_required: 409,
  too_far: 403,
  limit_reached: 409,
  cell_taken: 409,
  forbidden_zone: 409,
  not_found: 404,
  insufficient_resources: 409,
};

function sendError(reply: FastifyReply, error: unknown) {
  if (error instanceof OutpostError) {
    return reply
      .code(statusOf[error.code])
      .send({ error: error.code, message: error.message, ...(error.details as object | undefined) });
  }
  throw error;
}

/**
 * GET /outposts — my outposts with storage as of now.
 * POST /outposts {lat, lng} — place one where I stand.
 * GET /outposts/site?lat&lng — what one would bring where I stand, what it costs and why it cannot stand there.
 * DELETE /outposts/:id — take one down, from anywhere; what it holds is lost.
 * POST /outposts/:id/collect — empty its storage into my wallet (I must be near it).
 * GET|POST /dev/clock — dev only: move game time forward to watch storage grow.
 */
export function registerOutpostRoutes(app: FastifyInstance, config: Config, pool: Pool): void {
  app.get("/outposts", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    return { now: new Date(gameNow()).toISOString(), outposts: await listOutposts(pool, request.player.id) };
  });

  app.post("/outposts", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = pointSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Потрібні lat і lng." });
    try {
      return reply.code(201).send({ outpost: await placeOutpost(pool, request.player.id, parsed.data) });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/outposts/site", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = pointSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Потрібні lat і lng." });
    return { site: await previewOutpost(pool, request.player.id, parsed.data) };
  });

  app.delete<{ Params: { id: string } }>("/outposts/:id", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    try {
      if (!z.string().uuid().safeParse(request.params.id).success) {
        throw new OutpostError("not_found", "Такого аванпоста немає.");
      }
      await removeOutpost(pool, request.player.id, request.params.id);
      return { ok: true };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post<{ Params: { id: string } }>("/outposts/:id/collect", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    if (!z.string().uuid().safeParse(request.params.id).success) {
      return reply.code(404).send({ error: "not_found", message: "Такого аванпоста немає." });
    }
    try {
      return await collectOutpost(pool, request.player.id, request.params.id);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/dev/clock", async (_request, reply) => {
    if (!config.devMode) return reply.code(404).send({ error: "not_found", message: "Not found" });
    return { now: new Date(gameNow()).toISOString(), offsetHours: devClockOffsetMs() / 3_600_000 };
  });

  app.post("/dev/clock", async (request, reply) => {
    if (!config.devMode) return reply.code(404).send({ error: "not_found", message: "Not found" });
    const parsed = z
      .object({
        offsetHours: z
          .number()
          .min(0)
          .max(24 * 60),
      })
      .safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "offsetHours: 0..1440" });
    setDevClockOffset(parsed.data.offsetHours * 3_600_000);
    return { now: new Date(gameNow()).toISOString(), offsetHours: parsed.data.offsetHours };
  });
}
