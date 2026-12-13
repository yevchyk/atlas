import type { FastifyInstance } from "fastify";
import { hasRole, requireRole } from "../auth/roles";
import { type Pool, withTransaction } from "../db/pool";
import { loadUgcRules } from "./config";
import { readImageInfo } from "./image";
import type { ArtStorage } from "./storage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface UgcArt {
  id: string;
  url: string;
  mime: string;
  width: number;
  height: number;
  bytes: number;
}

export const artUrl = (id: string) => `/api/ugc/art/${id}`;

/**
 * Card art uploads: the body is the raw image (`Content-Type: image/*`), as a phone sends a picked photo
 * with fetch(). The server checks the real type and size from the bytes and names the file itself.
 */
export function registerArtRoutes(app: FastifyInstance, pool: Pool, storage: ArtStorage): void {
  const rules = loadUgcRules();

  app.register(async (scope) => {
    // Accept any image/* (and octet-stream) body as raw bytes, only on these routes.
    scope.addContentTypeParser(
      /^(image\/[a-z0-9.+-]+|application\/octet-stream)$/,
      { parseAs: "buffer", bodyLimit: rules.art.maxBytes },
      (_request, body, done) => done(null, body),
    );

    scope.post("/ugc/art", { bodyLimit: rules.art.maxBytes }, async (request, reply) => {
      const player = requireRole(request, reply, "player");
      if (!player) return reply;
      const data = request.body;
      if (!Buffer.isBuffer(data) || data.length === 0) {
        return reply.code(400).send({ error: "invalid_image", message: "Надішли картинку PNG, JPEG або WebP." });
      }
      const info = readImageInfo(data);
      if (!info) {
        return reply.code(400).send({ error: "invalid_image", message: "Це не PNG, JPEG чи WebP." });
      }
      const { minSide, maxSide, maxAspect } = rules.art;
      const short = Math.min(info.width, info.height);
      const long = Math.max(info.width, info.height);
      if (short < minSide || long > maxSide) {
        return reply.code(400).send({
          error: "invalid_size",
          message: `Картинка ${info.width}×${info.height}: потрібно від ${minSide} до ${maxSide} пікселів з кожного боку.`,
        });
      }
      if (long / short > maxAspect) {
        return reply
          .code(400)
          .send({ error: "invalid_aspect", message: "Картинка надто витягнута: потрібна майже квадратна." });
      }

      const result = await withTransaction(pool, async (client) => {
        await client.query("SELECT pg_advisory_xact_lock(hashtext('ugc-art:' || $1::text))", [player.id]);
        const { rows: today } = await client.query<{ n: number }>(
          "SELECT count(*)::int AS n FROM ugc_art WHERE owner_id = $1 AND created_at > now() - interval '1 day'",
          [player.id],
        );
        if ((today[0]?.n ?? 0) >= rules.art.uploadsPerDay) return "per_day" as const;
        const { rows: stored } = await client.query<{ n: number }>(
          "SELECT count(*)::int AS n FROM ugc_art WHERE owner_id = $1",
          [player.id],
        );
        if ((stored[0]?.n ?? 0) >= rules.art.maxStored) return "stored" as const;
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO ugc_art (owner_id, mime, bytes, width, height) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [player.id, info.mime, data.length, info.width, info.height],
        );
        const created = rows[0]?.id as string;
        // Written inside the transaction: if storage fails, no row points at missing bytes.
        await storage.put(created, data);
        return { created };
      });
      if (result === "per_day") {
        return reply
          .code(429)
          .send({ error: "too_many", message: `Не більше ${rules.art.uploadsPerDay} картинок на добу.` });
      }
      if (result === "stored") {
        return reply.code(429).send({
          error: "too_many_stored",
          message: `У тебе вже ${rules.art.maxStored} картинок: це межа на гравця в альфі. Напиши нам через «?».`,
        });
      }
      const id = result.created;
      const art: UgcArt = {
        id,
        url: artUrl(id),
        mime: info.mime,
        width: info.width,
        height: info.height,
        bytes: data.length,
      };
      return reply.code(201).send({ art });
    });
  });

  app.get<{ Params: { id: string } }>("/ugc/art/:id", async (request, reply) => {
    const notFound = () => reply.code(404).send({ error: "not_found", message: "Картинки немає." });
    if (!UUID.test(request.params.id)) return notFound();
    const { rows } = await pool.query<{ owner_id: string; mime: string; public: boolean }>(
      "SELECT owner_id, mime, public FROM ugc_art WHERE id = $1",
      [request.params.id],
    );
    const row = rows[0];
    if (!row) return notFound();
    // Art of cards not yet approved: only the author and moderators. Others get the same 404 as for nothing.
    const allowed = row.public || request.player?.id === row.owner_id || hasRole(request.player, "moderator");
    if (!allowed) return notFound();
    const data = await storage.get(request.params.id);
    if (!data) return notFound();
    return (
      reply
        .header("content-type", row.mime)
        .header("x-content-type-options", "nosniff")
        .header("content-security-policy", "default-src 'none'")
        // Unapproved art is checked per account on every request: a shared browser must not keep a copy.
        .header("cache-control", row.public ? "public, max-age=86400" : "private, no-store")
        .send(data)
    );
  });
}
