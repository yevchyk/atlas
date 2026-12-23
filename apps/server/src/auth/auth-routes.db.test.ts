import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig } from "../config";
import { seedIds } from "../seeds/types";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { hashPassword } from "./password";
import { createSession, SESSION_COOKIE, SESSION_TTL_DAYS } from "./sessions";

/**
 * Auth routes over HTTP with a real database: input checks, cookie attributes,
 * session lifetime, logout scope and what the responses never reveal.
 * Accounts are created directly in the database so these tests do not depend on
 * how registration itself is gated (invite codes and similar).
 */

function setCookieHeader(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value.join("\n") : (value ?? "");
}

function sessionCookie(setCookie: string | string[] | undefined): string {
  const match = setCookieHeader(setCookie).match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  if (!match?.[1]) throw new Error("no session cookie");
  return `${SESSION_COOKIE}=${match[1]}`;
}

describe.skipIf(!hasTestDatabase)("auth routes over HTTP (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let devApp: FastifyInstance;

  const password = "dnipro-odesa-2026";

  async function createAccount(email: string, name: string): Promise<string> {
    const { rows } = await db.pool.query<{ id: string }>(
      "INSERT INTO players (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id",
      [name, email, await hashPassword(password)],
    );
    return (rows[0] as { id: string }).id;
  }

  async function login(target: FastifyInstance, email: string, pass = password) {
    return target.inject({ method: "POST", url: "/auth/login", payload: { email, password: pass } });
  }

  async function sessionCount(playerId: string): Promise<number> {
    const { rows } = await db.pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM sessions WHERE player_id = $1",
      [playerId],
    );
    return rows[0]?.n ?? 0;
  }

  let olenaId: string;
  let tarasId: string;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
    devApp = buildApp({ config: loadConfig({ ATLAS_DEV_MODE: "true" }), pool: db.pool });
    olenaId = await createAccount("olena@example.com", "Олена");
    tarasId = await createAccount("taras@example.com", "Тарас");
  });

  afterAll(async () => {
    await app?.close();
    await devApp?.close();
    await db?.drop();
  });

  it("register rejects bad input with 400 invalid_input and writes nothing", async () => {
    const bad: unknown[] = [
      {},
      { email: "new@example.com", password: "long-enough-pass" },
      { email: "new@example.com", name: "Нова" },
      { password: "long-enough-pass", name: "Нова" },
      { email: "not-an-email", password: "long-enough-pass", name: "Нова" },
      { email: "new@example.com", password: "1234567", name: "Нова" },
      { email: "new@example.com", password: "long-enough-pass", name: "   " },
      { email: "new@example.com", password: "long-enough-pass", name: "Я".repeat(41) },
      { email: `${"a".repeat(195)}@example.com`, password: "long-enough-pass", name: "Нова" },
      { email: "new@example.com", password: "x".repeat(201), name: "Нова" },
      { email: 42, password: "long-enough-pass", name: "Нова" },
      { email: "new@example.com", password: 12345678, name: "Нова" },
      [],
    ];
    for (const payload of bad) {
      const response = await app.inject({ method: "POST", url: "/auth/register", payload: payload as object });
      expect(response.statusCode, JSON.stringify(payload)).toBe(400);
      expect(response.json().error).toBe("invalid_input");
      expect(response.headers["set-cookie"]).toBeUndefined();
    }
    const { rows } = await db.pool.query("SELECT 1 FROM players WHERE email = 'new@example.com'");
    expect(rows).toHaveLength(0);
  });

  it("login rejects malformed bodies with 400 and sets no cookie", async () => {
    const bad: unknown[] = [
      {},
      { email: "olena@example.com" },
      { password },
      { email: "olena", password },
      { email: "olena@example.com", password: "" },
      { email: "olena@example.com", password: "x".repeat(201) },
      { email: ["olena@example.com"], password },
    ];
    for (const payload of bad) {
      const response = await app.inject({ method: "POST", url: "/auth/login", payload: payload as object });
      expect(response.statusCode, JSON.stringify(payload)).toBe(400);
      expect(response.json().error).toBe("invalid_input");
      expect(response.headers["set-cookie"]).toBeUndefined();
    }
  });

  it("unknown email and wrong password get the same 401 answer (no account probing)", async () => {
    const unknown = await login(app, "nobody@example.com");
    const wrong = await login(app, "olena@example.com", "wrong-password");
    expect(unknown.statusCode).toBe(401);
    expect(wrong.statusCode).toBe(401);
    expect(unknown.json()).toEqual(wrong.json());
    expect(unknown.json().error).toBe("invalid_credentials");
    expect(unknown.headers["set-cookie"]).toBeUndefined();
    expect(wrong.headers["set-cookie"]).toBeUndefined();
    expect(await sessionCount(olenaId)).toBe(0);
  });

  it("an account without a password (the dev test player) cannot log in by password", async () => {
    await devApp.inject({ method: "POST", url: "/auth/dev-login" });
    await db.pool.query("UPDATE players SET email = 'tester@example.com' WHERE id = $1", [seedIds.testPlayer]);
    for (const pass of [password, "anything-at-all"]) {
      const response = await login(app, "tester@example.com", pass);
      expect(response.statusCode).toBe(401);
      expect(response.json().error).toBe("invalid_credentials");
    }
  });

  it("login trims and ignores email case; the password is case-sensitive", async () => {
    const response = await login(app, "  OLENA@Example.COM  ");
    expect(response.statusCode).toBe(200);
    expect(response.json().player).toEqual({ id: olenaId, name: "Олена", email: "olena@example.com", role: "player" });
    expect((await login(app, "olena@example.com", password.toUpperCase())).statusCode).toBe(401);
  });

  it("responses never include the password hash, and only hashes are stored", async () => {
    const response = await login(app, "olena@example.com");
    const body = response.body;
    expect(body).not.toContain("password");
    expect(body).not.toContain("scrypt");

    const token = sessionCookie(response.headers["set-cookie"]).split("=")[1] as string;
    expect(token.length).toBeGreaterThanOrEqual(40);
    const { rows: sessions } = await db.pool.query<{ id: string }>("SELECT id FROM sessions");
    expect(sessions.map((s) => s.id)).not.toContain(token);

    const { rows: players } = await db.pool.query<{ password_hash: string }>(
      "SELECT password_hash FROM players WHERE id = $1",
      [olenaId],
    );
    expect(players[0]?.password_hash).toMatch(/^scrypt\$/);
    expect(players[0]?.password_hash).not.toContain(password);

    const me = await app.inject({ method: "GET", url: "/me", headers: { cookie: `${SESSION_COOKIE}=${token}` } });
    expect(me.json()).toEqual({ player: { id: olenaId, name: "Олена", email: "olena@example.com", role: "player" } });
  });

  it("session cookie is httpOnly, SameSite=Lax, path /, 30 days; Secure outside dev mode only", async () => {
    const prod = setCookieHeader((await login(app, "taras@example.com")).headers["set-cookie"]);
    expect(prod).toContain("HttpOnly");
    expect(prod).toContain("SameSite=Lax");
    expect(prod).toContain("Path=/");
    expect(prod).toContain(`Max-Age=${SESSION_TTL_DAYS * 24 * 60 * 60}`);
    expect(prod).toContain("Secure");

    const dev = setCookieHeader((await login(devApp, "taras@example.com")).headers["set-cookie"]);
    expect(dev).toContain("HttpOnly");
    expect(dev).not.toContain("Secure");
  });

  it("each login is a separate session; logout ends only the one it was sent with", async () => {
    await db.pool.query("DELETE FROM sessions WHERE player_id = $1", [tarasId]);
    const phone = sessionCookie((await login(app, "taras@example.com")).headers["set-cookie"]);
    const laptop = sessionCookie((await login(app, "taras@example.com")).headers["set-cookie"]);
    expect(phone).not.toBe(laptop);
    expect(await sessionCount(tarasId)).toBe(2);

    const logout = await app.inject({ method: "POST", url: "/auth/logout", headers: { cookie: phone } });
    expect(logout.statusCode).toBe(200);
    expect(setCookieHeader(logout.headers["set-cookie"])).toMatch(
      new RegExp(`${SESSION_COOKIE}=;.*(Max-Age=0|Expires=Thu, 01 Jan 1970)`),
    );
    expect(await sessionCount(tarasId)).toBe(1);
    expect((await app.inject({ method: "GET", url: "/me", headers: { cookie: phone } })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/me", headers: { cookie: laptop } })).statusCode).toBe(200);
  });

  it("logout without a cookie or with an unknown token succeeds and touches no session", async () => {
    await login(app, "olena@example.com");
    const before = await sessionCount(olenaId);
    const bare = await app.inject({ method: "POST", url: "/auth/logout" });
    expect(bare.statusCode).toBe(200);
    expect(bare.json()).toEqual({ ok: true });
    const fake = await app.inject({
      method: "POST",
      url: "/auth/logout",
      headers: { cookie: `${SESSION_COOKIE}=made-up-token` },
    });
    expect(fake.statusCode).toBe(200);
    expect(await sessionCount(olenaId)).toBe(before);
  });

  it("/me is 401 without a cookie, with a made-up token and with an expired session", async () => {
    const expired = await createSession(db.pool, olenaId, new Date(Date.now() - (SESSION_TTL_DAYS + 1) * 86_400_000));
    const cookies = [
      undefined,
      `${SESSION_COOKIE}=made-up-token`,
      `${SESSION_COOKIE}=`,
      `${SESSION_COOKIE}=${expired}`,
    ];
    for (const cookie of cookies) {
      const me = await app.inject({ method: "GET", url: "/me", headers: cookie ? { cookie } : {} });
      expect(me.statusCode, String(cookie)).toBe(401);
      expect(me.json().error).toBe("unauthorized");
    }
  });

  it("a session dies with its player, and one player's cookie never shows another", async () => {
    const tarasCookie = sessionCookie((await login(app, "taras@example.com")).headers["set-cookie"]);
    const olenaCookie = sessionCookie((await login(app, "olena@example.com")).headers["set-cookie"]);
    const me = await app.inject({ method: "GET", url: "/me", headers: { cookie: tarasCookie } });
    expect(me.json().player.id).toBe(tarasId);
    expect(me.body).not.toContain("olena");

    const gone = await createAccount("gone@example.com", "Тимчасовий");
    const goneCookie = sessionCookie((await login(app, "gone@example.com")).headers["set-cookie"]);
    await db.pool.query("DELETE FROM players WHERE id = $1", [gone]);
    expect((await app.inject({ method: "GET", url: "/me", headers: { cookie: goneCookie } })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/me", headers: { cookie: olenaCookie } })).statusCode).toBe(200);
  });

  it("dev login: 404 in production without creating the test player; idempotent in dev mode", async () => {
    await db.pool.query("DELETE FROM players WHERE id = $1", [seedIds.testPlayer]);
    const prod = await app.inject({ method: "POST", url: "/auth/dev-login" });
    expect(prod.statusCode).toBe(404);
    expect(prod.headers["set-cookie"]).toBeUndefined();
    const { rows } = await db.pool.query("SELECT 1 FROM players WHERE id = $1", [seedIds.testPlayer]);
    expect(rows).toHaveLength(0);

    const first = await devApp.inject({ method: "POST", url: "/auth/dev-login" });
    const second = await devApp.inject({ method: "POST", url: "/auth/dev-login" });
    expect(first.json().player.id).toBe(seedIds.testPlayer);
    expect(second.json().player.id).toBe(seedIds.testPlayer);
    expect(sessionCookie(first.headers["set-cookie"])).not.toBe(sessionCookie(second.headers["set-cookie"]));
    const { rows: count } = await db.pool.query<{ n: number }>("SELECT count(*)::int AS n FROM players WHERE id = $1", [
      seedIds.testPlayer,
    ]);
    expect(count[0]?.n).toBe(1);
  });
});
