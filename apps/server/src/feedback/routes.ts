import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireRole } from "../auth/roles";
import { type Pool, withTransaction } from "../db/pool";

/** How many reports one player may send per hour. Enough for a tester, not for a script. */
export const FEEDBACK_PER_HOUR = 10;

const feedbackSchema = z.object({
  kind: z.enum(["bug", "idea", "other"]).default("bug"),
  text: z.string().trim().min(3).max(2000),
  page: z.string().max(200).optional(),
  screen: z
    .string()
    .regex(/^\d{2,5}x\d{2,5}$/)
    .optional(),
});

export interface FeedbackItem {
  id: string;
  playerName: string;
  kind: "bug" | "idea" | "other";
  text: string;
  page: string | null;
  userAgent: string | null;
  screen: string | null;
  createdAt: string;
}

/** Feedback from the game: players send, moderators and admins read. */
export function registerFeedbackRoutes(app: FastifyInstance, pool: Pool): void {
  app.post("/feedback", async (request, reply) => {
    const player = requireRole(request, reply, "player");
    if (!player) return reply;
    const parsed = feedbackSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_input", message: "Напиши хоча б кілька слів (до 2000 символів)." });
    }
    const { kind, text, page, screen } = parsed.data;
    const userAgent = String(request.headers["user-agent"] ?? "").slice(0, 300) || null;
    // A per-player lock makes "count, then insert" safe against parallel requests.
    const id = await withTransaction(pool, async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('feedback:' || $1::text))", [player.id]);
      const { rows: recent } = await client.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM feedback WHERE player_id = $1 AND created_at > now() - interval '1 hour'",
        [player.id],
      );
      if ((recent[0]?.n ?? 0) >= FEEDBACK_PER_HOUR) return null;
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO feedback (player_id, kind, text, page, user_agent, screen)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [player.id, kind, text, page ?? null, userAgent, screen ?? null],
      );
      return rows[0]?.id ?? null;
    });
    if (!id) {
      return reply.code(429).send({ error: "too_many", message: "Забагато повідомлень за годину. Спробуй пізніше." });
    }
    return reply.code(201).send({ id });
  });

  app.get("/admin/feedback", async (request, reply) => {
    if (!requireRole(request, reply, "moderator")) return reply;
    const { rows } = await pool.query<{
      id: string;
      player_name: string;
      kind: FeedbackItem["kind"];
      text: string;
      page: string | null;
      user_agent: string | null;
      screen: string | null;
      created_at: Date;
    }>(
      `SELECT f.id, p.name AS player_name, f.kind, f.text, f.page, f.user_agent, f.screen, f.created_at
       FROM feedback f JOIN players p ON p.id = f.player_id
       ORDER BY f.created_at DESC LIMIT 200`,
    );
    const items: FeedbackItem[] = rows.map((r) => ({
      id: r.id,
      playerName: r.player_name,
      kind: r.kind,
      text: r.text,
      page: r.page,
      userAgent: r.user_agent,
      screen: r.screen,
      createdAt: r.created_at.toISOString(),
    }));
    return { feedback: items };
  });
}
