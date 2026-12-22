import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { hashToken, SESSION_COOKIE } from "../auth/sessions";
import type { Pool } from "../db/pool";
import { isPushService, pushKeys, subscribe, unsubscribe } from "./service";

const base64url = (least: number, most: number) =>
  z
    .string()
    .min(least)
    .max(most)
    .regex(/^[\w-]+=*$/);
const subscriptionSchema = z.object({
  endpoint: z.string().max(1000).refine(isPushService),
  keys: z.object({ p256dh: base64url(80, 100), auth: base64url(16, 40) }),
});
const goneSchema = z.object({ endpoint: z.string().max(1000) });

const unauthorized = { error: "unauthorized", message: "Спершу увійди." };

/**
 * Notes on the phone while the game is closed:
 * GET /push — the key the browser needs to subscribe;
 * PUT /push/subscription — this browser wants notes, until it logs out;
 * DELETE /push/subscription {endpoint} — it does not any more.
 */
export function registerPushRoutes(app: FastifyInstance, pool: Pool): void {
  app.get("/push", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    return { key: (await pushKeys(pool)).publicKey };
  });

  app.put("/push/subscription", async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE];
    if (!request.player || !token) return reply.code(401).send(unauthorized);
    const body = subscriptionSchema.safeParse(request.body);
    if (!body.success) {
      return reply
        .code(400)
        .send({ error: "invalid_input", message: "Цей браузер надсилає сповіщення невідомим шляхом." });
    }
    await subscribe(pool, request.player.id, hashToken(token), body.data);
    return { ok: true };
  });

  app.delete("/push/subscription", async (request, reply) => {
    if (!request.player) return reply.code(401).send(unauthorized);
    const body = goneSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "invalid_input", message: "Бракує адреси підписки." });
    await unsubscribe(pool, request.player.id, body.data.endpoint);
    return { ok: true };
  });
}
