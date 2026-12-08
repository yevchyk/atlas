import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig } from "../config";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { SESSION_COOKIE } from "./sessions";

function sessionCookie(setCookie: string | string[] | undefined): string {
  const header = Array.isArray(setCookie) ? setCookie.join(";") : (setCookie ?? "");
  const match = header.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  if (!match?.[1]) throw new Error("no session cookie");
  return `${SESSION_COOKIE}=${match[1]}`;
}

describe.skipIf(!hasTestDatabase)("auth (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let devApp: FastifyInstance;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
    devApp = buildApp({ config: loadConfig({ ATLAS_DEV_MODE: "true" }), pool: db.pool });
  });

  afterAll(async () => {
    await app?.close();
    await devApp?.close();
    await db?.drop();
  });

  const account = { email: "Andriy@Example.com", password: "kyiv-lviv-2026", name: "Андрій" };

  it("registers, keeps the session and shows the player", async () => {
    const register = await app.inject({ method: "POST", url: "/auth/register", payload: account });
    expect(register.statusCode).toBe(201);
    expect(register.json().player).toMatchObject({ name: "Андрій", email: "andriy@example.com" });
    const cookie = sessionCookie(register.headers["set-cookie"]);
    expect(String(register.headers["set-cookie"])).toContain("HttpOnly");

    const me = await app.inject({ method: "GET", url: "/me", headers: { cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json().player.name).toBe("Андрій");
  });

  it("refuses a second account with the same email in any case", async () => {
    const again = await app.inject({
      method: "POST",
      url: "/auth/register",
      payload: { ...account, email: "ANDRIY@example.com" },
    });
    expect(again.statusCode).toBe(409);
  });

  it("logs in with the right password only", async () => {
    const wrong = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: account.email, password: "nope-nope" },
    });
    expect(wrong.statusCode).toBe(401);
    const right = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: account.email, password: account.password },
    });
    expect(right.statusCode).toBe(200);
  });

  it("logout ends the session", async () => {
    const login = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: account.email, password: account.password },
    });
    const cookie = sessionCookie(login.headers["set-cookie"]);
    await app.inject({ method: "POST", url: "/auth/logout", headers: { cookie } });
    const me = await app.inject({ method: "GET", url: "/me", headers: { cookie } });
    expect(me.statusCode).toBe(401);
  });

  it("rejects short passwords", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/auth/register",
      payload: { email: "b@example.com", password: "short", name: "Б" },
    });
    expect(response.statusCode).toBe(400);
  });

  it("dev login exists only in dev mode", async () => {
    const prod = await app.inject({ method: "POST", url: "/auth/dev-login" });
    expect(prod.statusCode).toBe(404);
    const dev = await devApp.inject({ method: "POST", url: "/auth/dev-login" });
    expect(dev.statusCode).toBe(200);
    expect(dev.json().player.name).toBe("Тестовий гравець");
  });
});
