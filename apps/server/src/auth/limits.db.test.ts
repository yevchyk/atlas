import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig } from "../config";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { setPasswordByEmail } from "./accounts";
import { SESSION_COOKIE } from "./sessions";

describe.skipIf(!hasTestDatabase)("accounts of real players", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
    await app.ready();
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });
  const post = (url: string, payload: object) => app.inject({ method: "POST", url, payload });
  const olha = { email: "olha@example.com", password: "long enough", name: "Ольга" };

  it("says in Ukrainian what is wrong with a new account", async () => {
    expect((await post("/auth/register", { ...olha, email: "olha" })).json().message).toContain("пошти");
    expect((await post("/auth/register", { ...olha, password: "short" })).json().message).toContain("Пароль");
    expect((await post("/auth/register", { ...olha, name: " " })).json().message).toContain("Ім'я");
  });

  it("does not let anybody guess a password for long", async () => {
    expect((await post("/auth/register", olha)).statusCode).toBe(201);
    const codes: number[] = [];
    for (let i = 0; i < 10; i++) {
      codes.push((await post("/auth/login", { email: olha.email, password: `guess ${i}` })).statusCode);
    }
    expect(codes).toEqual([...Array(8).fill(401), 429, 429]);
    const right = await post("/auth/login", { email: olha.email, password: olha.password });
    expect(right.statusCode).toBe(429);
    expect(Number(right.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("a new password from the admin ends the old sessions", async () => {
    const mark = { email: "mark@example.com", password: "long enough", name: "Марко" };
    const joined = await post("/auth/register", mark);
    const cookie = joined.cookies.find((c) => c.name === SESSION_COOKIE)?.value as string;
    const me = () => app.inject({ url: "/me", cookies: { [SESSION_COOKIE]: cookie } });
    expect((await me()).statusCode).toBe(200);
    expect(await setPasswordByEmail(db.pool, "MARK@example.com", "quite another")).toBe(true);
    expect((await me()).statusCode).toBe(401);
    expect((await post("/auth/login", mark)).statusCode).toBe(401);
    expect((await post("/auth/login", { ...mark, password: "quite another" })).statusCode).toBe(200);
    expect(await setPasswordByEmail(db.pool, "nobody@example.com", "quite another")).toBe(false);
  });
});
