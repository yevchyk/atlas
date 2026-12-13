import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { setRoleByEmail } from "../auth/roles";
import { SESSION_COOKIE } from "../auth/sessions";
import { loadConfig } from "../config";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { FEEDBACK_PER_HOUR } from "./routes";

describe.skipIf(!hasTestDatabase)("feedback (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let n = 0;

  const register = async () => {
    const email = `tester${++n}@test.dev`;
    const response = await app.inject({
      method: "POST",
      url: "/auth/register",
      payload: { email, password: "correct horse battery", name: `Тестер ${n}` },
    });
    const token = String(response.headers["set-cookie"]).match(new RegExp(`${SESSION_COOKIE}=([^;]+)`))?.[1];
    return { email, cookie: `${SESSION_COOKIE}=${token}` };
  };

  const send = (cookie: string | undefined, payload: Record<string, unknown>) =>
    app.inject({
      method: "POST",
      url: "/feedback",
      headers: { ...(cookie ? { cookie } : {}), "user-agent": "Mozilla/5.0 (iPhone)" },
      payload,
    });

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
  });

  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  it("stores a report with its context and shows it to moderators only", async () => {
    const player = await register();
    const sent = await send(player.cookie, {
      kind: "bug",
      text: "Кнопка «Забрати» не тисне",
      page: "/castle",
      screen: "390x844",
    });
    expect(sent.statusCode).toBe(201);

    const asPlayer = await app.inject({ method: "GET", url: "/admin/feedback", headers: { cookie: player.cookie } });
    expect(asPlayer.statusCode).toBe(403);

    const moderator = await register();
    await setRoleByEmail(db.pool, moderator.email, "moderator");
    const list = await app.inject({ method: "GET", url: "/admin/feedback", headers: { cookie: moderator.cookie } });
    expect(list.json().feedback[0]).toMatchObject({
      playerName: "Тестер 1",
      kind: "bug",
      text: "Кнопка «Забрати» не тисне",
      page: "/castle",
      screen: "390x844",
      userAgent: "Mozilla/5.0 (iPhone)",
    });
  });

  it("refuses guests and empty text", async () => {
    expect((await send(undefined, { text: "привіт" })).statusCode).toBe(401);
    const player = await register();
    expect((await send(player.cookie, { text: "  " })).statusCode).toBe(400);
  });

  it("limits reports per hour, also for parallel requests", async () => {
    const player = await register();
    const results = await Promise.all(
      Array.from({ length: FEEDBACK_PER_HOUR + 5 }, (_, i) => send(player.cookie, { text: `Повідомлення ${i}` })),
    );
    expect(results.filter((r) => r.statusCode === 201)).toHaveLength(FEEDBACK_PER_HOUR);
    expect(results.filter((r) => r.statusCode === 429)).toHaveLength(5);
  });
});
