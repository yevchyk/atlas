import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig } from "../config";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { createSession, hashToken, SESSION_COOKIE, SESSION_TTL_DAYS } from "./sessions";

const DAY = 24 * 60 * 60 * 1000;

describe.skipIf(!hasTestDatabase)("a game without an email (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
  });
  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  const post = (url: string, payload: object, cookie?: string) =>
    app.inject({ method: "POST", url, payload, ...(cookie ? { headers: { cookie } } : {}) });
  const cookieOf = (header: string | string[] | undefined): string => {
    const found = [header].flat().find((c) => c?.startsWith(`${SESSION_COOKIE}=`));
    if (!found) throw new Error("no session cookie");
    return found.split(";")[0] as string;
  };

  it("begins with a name alone and is kept later with the same player", async () => {
    const joined = await post("/auth/guest", { name: "  Мандрівник  " });
    expect(joined.statusCode).toBe(201);
    const { player } = joined.json();
    expect(player).toMatchObject({ name: "Мандрівник", email: null, role: "player" });
    const cookie = cookieOf(joined.headers["set-cookie"]);

    const kept = await post("/auth/keep", { email: "Mandrivnyk@Example.com", password: "dovha-doroha" }, cookie);
    expect(kept.statusCode).toBe(200);
    expect(kept.json().player).toEqual({ ...player, email: "mandrivnyk@example.com" });

    // Another phone: the same game.
    const back = await post("/auth/login", { email: "mandrivnyk@example.com", password: "dovha-doroha" });
    expect(back.json().player.id).toBe(player.id);
    // Once kept, the email is not changed this way.
    const again = await post("/auth/keep", { email: "other@example.com", password: "dovha-doroha" }, cookie);
    expect([again.statusCode, again.json().error]).toEqual([409, "already_kept"]);
  });

  it("asks for a name, and for a session to keep a game", async () => {
    expect((await post("/auth/guest", { name: "   " })).statusCode).toBe(400);
    expect((await post("/auth/guest", {})).statusCode).toBe(400);
    expect((await post("/auth/keep", { email: "a@example.com", password: "dovha-doroha" })).statusCode).toBe(401);
  });

  it("does not give away an email that belongs to somebody", async () => {
    await db.pool.query("INSERT INTO players (name, email, password_hash) VALUES ('Є', 'taken@example.com', 'x')");
    const joined = await post("/auth/guest", { name: "Гість" });
    const cookie = cookieOf(joined.headers["set-cookie"]);
    const kept = await post("/auth/keep", { email: "TAKEN@example.com", password: "dovha-doroha" }, cookie);
    expect([kept.statusCode, kept.json().error]).toEqual([409, "email_taken"]);
    const short = await post("/auth/keep", { email: "mine@example.com", password: "123" }, cookie);
    expect(short.statusCode).toBe(400);
    const { rows } = await db.pool.query("SELECT email FROM players WHERE id = $1", [joined.json().player.id]);
    expect(rows[0].email).toBeNull();
  });

  it("keeps whoever plays signed in: an ageing session gets its full life again", async () => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ('Давній') RETURNING id");
    const id = (rows[0] as { id: string }).id;
    const old = await createSession(db.pool, id, new Date(Date.now() - 20 * DAY));
    const young = await createSession(db.pool, id, new Date(Date.now() - 5 * DAY));
    const me = (token: string) =>
      app.inject({ method: "GET", url: "/me", headers: { cookie: `${SESSION_COOKIE}=${token}` } });
    const first = await me(old);
    expect(cookieOf(first.headers["set-cookie"])).toBe(`${SESSION_COOKIE}=${old}`);
    const { rows: s } = await db.pool.query<{ expires_at: Date }>("SELECT expires_at FROM sessions WHERE id = $1", [
      hashToken(old),
    ]);
    expect((s[0] as { expires_at: Date }).expires_at.getTime()).toBeGreaterThan(
      Date.now() + (SESSION_TTL_DAYS - 1) * DAY,
    );
    expect((await me(young)).headers["set-cookie"]).toBeUndefined();
    expect((await me(old)).headers["set-cookie"]).toBeUndefined();
  });
});
