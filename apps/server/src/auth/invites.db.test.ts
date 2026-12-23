import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig } from "../config";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { generateInviteCode, normalizeInviteCode } from "./invites";
import { setRoleByEmail } from "./roles";
import { SESSION_COOKIE } from "./sessions";

describe("invite codes", () => {
  it("are 8 unambiguous characters and normalise any typing", () => {
    const code = generateInviteCode();
    expect(code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    expect(normalizeInviteCode(" abcd-efgh ")).toBe("ABCDEFGH");
  });
});

describe.skipIf(!hasTestDatabase)("invites (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let openApp: FastifyInstance;
  let adminCookie: string;
  let n = 0;

  const cookieOf = (setCookie: unknown) =>
    `${SESSION_COOKIE}=${String(setCookie).match(new RegExp(`${SESSION_COOKIE}=([^;]+)`))?.[1]}`;

  const register = (target: FastifyInstance, inviteCode?: string) =>
    target.inject({
      method: "POST",
      url: "/auth/register",
      payload: { email: `p${++n}@test.dev`, password: "correct horse battery", name: `Гравець ${n}`, inviteCode },
    });

  const newInvite = async (payload: Record<string, unknown> = {}) => {
    const response = await app.inject({
      method: "POST",
      url: "/admin/invites",
      headers: { cookie: adminCookie },
      payload,
    });
    expect(response.statusCode).toBe(201);
    return response.json().invite as { code: string; usesLeft: number };
  };

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: { ...loadConfig({}), inviteOnly: true }, pool: db.pool });
    openApp = buildApp({ config: loadConfig({}), pool: db.pool });
    const admin = await register(openApp);
    adminCookie = cookieOf(admin.headers["set-cookie"]);
    await setRoleByEmail(db.pool, admin.json().player.email, "admin");
  });

  afterAll(async () => {
    await app?.close();
    await openApp?.close();
    await db?.drop();
  });

  it("tells the form whether a code is needed", async () => {
    expect((await app.inject({ method: "GET", url: "/auth/config" })).json()).toEqual({ inviteOnly: true });
    expect((await openApp.inject({ method: "GET", url: "/auth/config" })).json()).toEqual({ inviteOnly: false });
  });

  it("registers without a code when the alpha is open", async () => {
    expect((await register(openApp)).statusCode).toBe(201);
  });

  it("refuses registration without a code or with a wrong one, and leaves no account behind", async () => {
    const without = await register(app);
    expect(without.statusCode).toBe(400);
    expect(without.json().error).toBe("invite_required");
    const wrong = await register(app, "ZZZZ-ZZZZ");
    expect(wrong.json().error).toBe("invalid_invite");
    const { rows } = await db.pool.query("SELECT 1 FROM players WHERE email = $1", [`p${n}@test.dev`]);
    expect(rows).toHaveLength(0);
  });

  it("uses a code up and records who used it", async () => {
    const invite = await newInvite({ uses: 2, note: "друзі" });
    expect(invite.code).toMatch(/^.{4}-.{4}$/);
    expect((await register(app, invite.code.toLowerCase())).statusCode).toBe(201);
    expect((await register(app, invite.code)).statusCode).toBe(201);
    expect((await register(app, invite.code)).json().error).toBe("invalid_invite");

    const list = await app.inject({ method: "GET", url: "/admin/invites", headers: { cookie: adminCookie } });
    const listed = list.json().invites.find((i: { code: string }) => i.code === invite.code);
    expect(listed).toMatchObject({ usesLeft: 0, maxUses: 2, note: "друзі" });
    expect(listed.usedBy).toHaveLength(2);
  });

  it("refuses an expired code", async () => {
    const invite = await newInvite();
    await db.pool.query("UPDATE invites SET expires_at = now() - interval '1 minute' WHERE code = $1", [
      normalizeInviteCode(invite.code),
    ]);
    expect((await register(app, invite.code)).json().error).toBe("invalid_invite");
  });

  it("gives a single-use code to one of many parallel registrations", async () => {
    const invite = await newInvite({ uses: 1 });
    const results = await Promise.all(Array.from({ length: 5 }, () => register(app, invite.code)));
    expect(results.filter((r) => r.statusCode === 201)).toHaveLength(1);
  });

  it("lets only admins manage invites", async () => {
    const player = await register(openApp);
    const cookie = cookieOf(player.headers["set-cookie"]);
    expect((await app.inject({ method: "GET", url: "/admin/invites", headers: { cookie } })).statusCode).toBe(403);
    await setRoleByEmail(db.pool, player.json().player.email, "moderator");
    expect((await app.inject({ method: "POST", url: "/admin/invites", headers: { cookie } })).statusCode).toBe(403);
  });
});
