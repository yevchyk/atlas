import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Config } from "../config";
import { type Pool, withTransaction } from "../db/pool";
import { seedIds } from "../seeds/types";
import { consumeInvite, createInvite, listInvites } from "./invites";
import { hashPassword, verifyPassword } from "./password";
import { requireRole } from "./roles";
import {
  createSession,
  deleteSession,
  findSessionPlayer,
  type Player,
  SESSION_COOKIE,
  SESSION_TTL_DAYS,
} from "./sessions";

const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(8).max(200),
  name: z.string().trim().min(1).max(40),
  inviteCode: z.string().trim().max(40).optional(),
});

const createInviteSchema = z.object({
  uses: z.number().int().min(1).max(100).default(1),
  days: z.number().int().min(1).max(365).nullable().default(14),
  note: z.string().trim().max(200).nullable().default(null),
});

class InvalidInvite extends Error {}

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(200),
});

declare module "fastify" {
  interface FastifyRequest {
    player: Player | null;
  }
}

/** Accounts for the alpha: email + password, session in an httpOnly cookie. */
export function registerAuthRoutes(app: FastifyInstance, config: Config, pool: Pool): void {
  const setSessionCookie = (reply: FastifyReply, token: string) => {
    reply.setCookie(SESSION_COOKIE, token, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: !config.devMode,
      maxAge: SESSION_TTL_DAYS * 24 * 60 * 60,
    });
  };

  app.decorateRequest("player", null);
  app.addHook("preHandler", async (request: FastifyRequest) => {
    const token = request.cookies[SESSION_COOKIE];
    request.player = token ? await findSessionPlayer(pool, token) : null;
  });

  app.post("/auth/register", async (request, reply) => {
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_input", message: parsed.error.issues[0]?.message ?? "" });
    }
    const { email, password, name, inviteCode } = parsed.data;
    if (config.inviteOnly && !inviteCode) {
      return reply.code(400).send({ error: "invite_required", message: "Потрібен код запрошення." });
    }
    const passwordHash = await hashPassword(password);
    try {
      const player = await withTransaction(pool, async (client) => {
        const { rows } = await client.query<Player>(
          "INSERT INTO players (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email, role",
          [name, email, passwordHash],
        );
        const created = rows[0] as Player;
        if (config.inviteOnly && !(await consumeInvite(client, inviteCode ?? "", created.id))) {
          throw new InvalidInvite();
        }
        return created;
      });
      setSessionCookie(reply, await createSession(pool, player.id));
      return reply.code(201).send({ player });
    } catch (error) {
      if (error instanceof InvalidInvite) {
        return reply.code(400).send({
          error: "invalid_invite",
          message: "Код запрошення не підходить: невірний, використаний або прострочений.",
        });
      }
      if ((error as { code?: string }).code === "23505") {
        return reply.code(409).send({ error: "email_taken", message: "Цей email уже зареєстровано." });
      }
      throw error;
    }
  });

  app.post("/auth/login", async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Потрібні email і пароль." });
    const { rows } = await pool.query<Player & { password_hash: string | null }>(
      "SELECT id, name, email, role, password_hash FROM players WHERE lower(email) = $1",
      [parsed.data.email],
    );
    const row = rows[0];
    const ok = row?.password_hash ? await verifyPassword(parsed.data.password, row.password_hash) : false;
    if (!row || !ok) {
      return reply.code(401).send({ error: "invalid_credentials", message: "Невірний email або пароль." });
    }
    setSessionCookie(reply, await createSession(pool, row.id));
    return { player: { id: row.id, name: row.name, email: row.email, role: row.role } };
  });

  /** What the registration form needs to know before the player has an account. */
  app.get("/auth/config", async () => ({ inviteOnly: config.inviteOnly }));

  app.post("/admin/invites", async (request, reply) => {
    const admin = requireRole(request, reply, "admin");
    if (!admin) return reply;
    const parsed = createInviteSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_input", message: parsed.error.issues[0]?.message ?? "" });
    }
    const { uses, days, note } = parsed.data;
    const expiresAt = days === null ? null : new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    const invite = await createInvite(pool, { createdBy: admin.id, uses, expiresAt, note });
    return reply.code(201).send({ invite });
  });

  app.get("/admin/invites", async (request, reply) => {
    if (!requireRole(request, reply, "admin")) return reply;
    return { invites: await listInvites(pool) };
  });

  app.post("/auth/logout", async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE];
    if (token) await deleteSession(pool, token);
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  });

  app.get("/me", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    return { player: request.player };
  });

  /** Dev only: log in as the seeded test player without a password. */
  app.post("/auth/dev-login", async (_request, reply) => {
    if (!config.devMode) return reply.code(404).send({ error: "not_found", message: "Not found" });
    await pool.query("INSERT INTO players (id, name) VALUES ($1, 'Тестовий гравець') ON CONFLICT (id) DO NOTHING", [
      seedIds.testPlayer,
    ]);
    const { rows } = await pool.query<Player>("SELECT id, name, email, role FROM players WHERE id = $1", [
      seedIds.testPlayer,
    ]);
    setSessionCookie(reply, await createSession(pool, seedIds.testPlayer));
    return { player: rows[0] };
  });
}
