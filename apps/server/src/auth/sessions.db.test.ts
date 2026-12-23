import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig } from "../config";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { createSession, deleteSession, findSessionPlayer, SESSION_COOKIE, SESSION_TTL_DAYS } from "./sessions";

const DAY_MS = 24 * 60 * 60 * 1000;

describe.skipIf(!hasTestDatabase)("sessions (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let playerId: string;

  beforeAll(async () => {
    db = await createTestDatabase();
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ('Оля') RETURNING id");
    playerId = rows[0]?.id as string;
  });

  afterAll(async () => {
    await db?.drop();
  });

  it("works until the last moment of its lifetime and not after", async () => {
    const start = new Date("2026-01-01T00:00:00Z");
    const end = start.getTime() + SESSION_TTL_DAYS * DAY_MS;
    const token = await createSession(db.pool, playerId, start);
    expect(await findSessionPlayer(db.pool, token, new Date(end - 1))).toMatchObject({ id: playerId, name: "Оля" });
    expect(await findSessionPlayer(db.pool, token, new Date(end))).toBeNull();
  });

  it("stores only a hash: what is in the database does not log anyone in", async () => {
    const token = await createSession(db.pool, playerId);
    const { rows } = await db.pool.query<{ id: string }>("SELECT id FROM sessions");
    expect(rows.length).toBeGreaterThan(0);
    for (const { id } of rows) {
      expect(id).not.toBe(token);
      expect(await findSessionPlayer(db.pool, id)).toBeNull();
    }
  });

  it("logging out on one device keeps the other one logged in", async () => {
    const phone = await createSession(db.pool, playerId);
    const laptop = await createSession(db.pool, playerId);
    await deleteSession(db.pool, phone);
    expect(await findSessionPlayer(db.pool, phone)).toBeNull();
    expect(await findSessionPlayer(db.pool, laptop)).toMatchObject({ id: playerId });
  });

  it("the server refuses the cookie of an expired session", async () => {
    const app = buildApp({ config: loadConfig({}), pool: db.pool });
    const ask = async (token: string) =>
      (await app.inject({ method: "GET", url: "/me", cookies: { [SESSION_COOKIE]: token } })).statusCode;
    const expired = new Date(Date.now() - (SESSION_TTL_DAYS + 1) * DAY_MS);
    expect(await ask(await createSession(db.pool, playerId, expired))).toBe(401);
    expect(await ask(await createSession(db.pool, playerId))).toBe(200);
    await app.close();
  });

  it("sends the cookie over HTTPS only in production", async () => {
    const register = async (env: NodeJS.ProcessEnv, email: string) => {
      const app = buildApp({ config: loadConfig(env), pool: db.pool });
      const payload = { email, password: "kyiv-lviv-2026", name: "Оля" };
      const response = await app.inject({ method: "POST", url: "/auth/register", payload });
      await app.close();
      return response.cookies.find((cookie) => cookie.name === SESSION_COOKIE);
    };
    expect(await register({}, "prod@example.com")).toMatchObject({ secure: true, httpOnly: true, sameSite: "Lax" });
    expect((await register({ ATLAS_DEV_MODE: "true" }, "dev@example.com"))?.secure).toBeFalsy();
  });
});
