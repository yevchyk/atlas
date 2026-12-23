import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig } from "../config";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { hasRole, requireRole, setRoleByEmail } from "./roles";
import { SESSION_COOKIE } from "./sessions";

describe("hasRole", () => {
  it("ranks admin above moderator above player", () => {
    expect(hasRole({ role: "admin" }, "moderator")).toBe(true);
    expect(hasRole({ role: "moderator" }, "moderator")).toBe(true);
    expect(hasRole({ role: "player" }, "moderator")).toBe(false);
    expect(hasRole({ role: "moderator" }, "admin")).toBe(false);
    expect(hasRole(null, "player")).toBe(false);
  });
});

describe.skipIf(!hasTestDatabase)("roles (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
    app.get("/test/moderation", async (request, reply) => {
      const player = requireRole(request, reply, "moderator");
      if (!player) return reply;
      return { ok: true, role: player.role };
    });
  });

  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  const register = async (email: string) => {
    const response = await app.inject({
      method: "POST",
      url: "/auth/register",
      payload: { email, password: "correct horse battery", name: "Гравець" },
    });
    const match = String(response.headers["set-cookie"]).match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
    return { player: response.json().player, cookie: `${SESSION_COOKIE}=${match?.[1]}` };
  };

  it("gives a new player the player role", async () => {
    const { player, cookie } = await register("new@test.dev");
    expect(player.role).toBe("player");
    const me = await app.inject({ method: "GET", url: "/me", headers: { cookie } });
    expect(me.json().player.role).toBe("player");
  });

  it("guards a route by role: 401 for guests, 403 for players, ok for moderators and admins", async () => {
    expect((await app.inject({ method: "GET", url: "/test/moderation" })).statusCode).toBe(401);

    const { cookie } = await register("mod@test.dev");
    expect((await app.inject({ method: "GET", url: "/test/moderation", headers: { cookie } })).statusCode).toBe(403);

    expect(await setRoleByEmail(db.pool, "MOD@test.dev", "moderator")).toBe(true);
    const asModerator = await app.inject({ method: "GET", url: "/test/moderation", headers: { cookie } });
    expect(asModerator.statusCode).toBe(200);
    expect(asModerator.json().role).toBe("moderator");

    await setRoleByEmail(db.pool, "mod@test.dev", "admin");
    expect((await app.inject({ method: "GET", url: "/test/moderation", headers: { cookie } })).statusCode).toBe(200);
  });

  it("reports an unknown email when setting a role", async () => {
    expect(await setRoleByEmail(db.pool, "nobody@test.dev", "admin")).toBe(false);
  });

  it("refuses an unknown role in the database", async () => {
    await expect(db.pool.query("UPDATE players SET role = 'king'")).rejects.toThrow();
  });
});
