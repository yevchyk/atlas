import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Config } from "../config";
import type { Pool } from "../db/pool";
import { seedIds } from "../seeds/types";
import { RateLimit } from "../util/rate-limit";
import { hashPassword, verifyPassword } from "./password";
import {
  createSession,
  deleteSession,
  findSessionPlayer,
  type Player,
  renewSession,
  SESSION_COOKIE,
  SESSION_TTL_DAYS,
} from "./sessions";

const guestSchema = z.object({ name: z.string().trim().min(1).max(40) });
const keepSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(8).max(200),
});
const registerSchema = keepSchema.merge(guestSchema);

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(200),
});

/** What is wrong with a new account, in words of the player. */
function registerTrouble(error: z.ZodError): string {
  const field = error.issues[0]?.path[0];
  if (field === "email") return "Перевір адресу пошти.";
  if (field === "password") return "Пароль має бути від 8 до 200 знаків.";
  return "Ім'я має бути від 1 до 40 знаків.";
}

declare module "fastify" {
  interface FastifyRequest {
    player: Player | null;
  }
}

const MINUTE = 60_000;
const tooMany = (reply: FastifyReply, seconds: number) =>
  reply
    .code(429)
    .header("retry-after", seconds)
    .send({ error: "too_many", message: `Забагато спроб. Зачекай ${Math.ceil(seconds / 60)} хв.` });

const isTaken = (error: unknown): boolean => (error as { code?: string }).code === "23505";
const taken = (reply: FastifyReply) =>
  reply.code(409).send({ error: "email_taken", message: "Цей email уже зареєстровано." });

/**
 * Accounts: a name is enough to play, an email with a password brings the game back on another phone. The session
 * lives in an httpOnly cookie.
 */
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

  // Many phones of one mobile operator share an address, so the limits by address are wide and those by email narrow.
  const joins = new RateLimit(20, 60 * MINUTE);
  const tries = new RateLimit(60, 10 * MINUTE);
  const guesses = new RateLimit(8, 10 * MINUTE);
  const keeps = new RateLimit(10, 10 * MINUTE);

  app.decorateRequest("player", null);
  app.addHook("preHandler", async (request: FastifyRequest) => {
    const token = request.cookies[SESSION_COOKIE];
    request.player = token ? await findSessionPlayer(pool, token) : null;
  });

  app.post("/auth/register", async (request, reply) => {
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_input", message: registerTrouble(parsed.error) });
    }
    const wait = joins.hit(request.ip);
    if (wait !== null) return tooMany(reply, wait);
    const { email, password, name } = parsed.data;
    try {
      const { rows } = await pool.query<Player>(
        "INSERT INTO players (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email, role",
        [name, email, await hashPassword(password)],
      );
      const player = rows[0] as Player;
      setSessionCookie(reply, await createSession(pool, player.id));
      return reply.code(201).send({ player });
    } catch (error) {
      if (isTaken(error)) return taken(reply);
      throw error;
    }
  });

  /** A game without an email: it lives as long as the session of this phone, until `/auth/keep`. */
  app.post("/auth/guest", async (request, reply) => {
    const parsed = guestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_input", message: registerTrouble(parsed.error) });
    }
    const wait = joins.hit(request.ip);
    if (wait !== null) return tooMany(reply, wait);
    const { rows } = await pool.query<Player>(
      "INSERT INTO players (name) VALUES ($1) RETURNING id, name, email, role",
      [parsed.data.name],
    );
    const player = rows[0] as Player;
    setSessionCookie(reply, await createSession(pool, player.id));
    return reply.code(201).send({ player });
  });

  /** Gives the game of a guest an email and a password. Nothing of the game changes. */
  app.post("/auth/keep", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    const parsed = keepSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_input", message: registerTrouble(parsed.error) });
    }
    const wait = keeps.hit(request.player.id);
    if (wait !== null) return tooMany(reply, wait);
    try {
      const { rows } = await pool.query<Player>(
        `UPDATE players SET email = $2, password_hash = $3 WHERE id = $1 AND email IS NULL
         RETURNING id, name, email, role`,
        [request.player.id, parsed.data.email, await hashPassword(parsed.data.password)],
      );
      if (!rows[0]) return reply.code(409).send({ error: "already_kept", message: "Гру вже збережено." });
      return { player: rows[0] };
    } catch (error) {
      if (isTaken(error)) return taken(reply);
      throw error;
    }
  });

  app.post("/auth/login", async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_input", message: "Потрібні email і пароль." });
    const wait = tries.hit(request.ip) ?? guesses.hit(parsed.data.email);
    if (wait !== null) return tooMany(reply, wait);
    const { rows } = await pool.query<Player & { password_hash: string | null }>(
      "SELECT id, name, email, role, password_hash FROM players WHERE lower(email) = $1",
      [parsed.data.email],
    );
    const row = rows[0];
    const ok = row?.password_hash ? await verifyPassword(parsed.data.password, row.password_hash) : false;
    if (!row || !ok) {
      return reply.code(401).send({ error: "invalid_credentials", message: "Невірний email або пароль." });
    }
    guesses.forget(parsed.data.email);
    setSessionCookie(reply, await createSession(pool, row.id));
    return { player: { id: row.id, name: row.name, email: row.email, role: row.role } };
  });

  app.post("/auth/logout", async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE];
    if (token) await deleteSession(pool, token);
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  });

  app.get("/me", async (request, reply) => {
    if (!request.player) return reply.code(401).send({ error: "unauthorized", message: "Потрібно увійти." });
    // The game has been opened: whoever plays stays signed in.
    const token = request.cookies[SESSION_COOKIE];
    if (token && (await renewSession(pool, token))) setSessionCookie(reply, token);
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
