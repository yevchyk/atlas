import { cellOf, offsetMeters } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig } from "../config";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";

const kyiv = { lat: 50.4501, lng: 30.5234 };

describe.skipIf(!hasTestDatabase)("movement anti-cheat (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let devApp: FastifyInstance;
  let cookie = "";
  let devCookie = "";
  let playerId = "";

  const report = (target: FastifyInstance, withCookie: string, point: { lat: number; lng: number }, source = "gps") =>
    target.inject({ method: "POST", url: "/location", headers: { cookie: withCookie }, payload: { ...point, source } });
  const ago = (interval: string) =>
    db.pool.query(`UPDATE player_location SET updated_at = now() - interval '${interval}' WHERE player_id = $1`, [
      playerId,
    ]);
  const storedCell = async () =>
    (await db.pool.query<{ cell: string }>("SELECT cell FROM player_location WHERE player_id = $1", [playerId])).rows[0]
      ?.cell;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
    devApp = buildApp({ config: loadConfig({ ATLAS_DEV_MODE: "true" }), pool: db.pool });
    const registered = await app.inject({
      method: "POST",
      url: "/auth/register",
      payload: { email: "runner@test.dev", password: "correct horse battery", name: "Бігун" },
    });
    const setCookie = registered.headers["set-cookie"];
    cookie = ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";
    playerId = (registered.json() as { player: { id: string } }).player.id;
    const dev = await devApp.inject({ method: "POST", url: "/auth/dev-login" });
    const devSet = dev.headers["set-cookie"];
    devCookie = ((Array.isArray(devSet) ? devSet[0] : devSet) ?? "").split(";")[0] ?? "";
  });

  beforeEach(async () => {
    await db.pool.query("DELETE FROM player_location");
    await db.pool.query("DELETE FROM movement_flags");
  });

  afterAll(async () => {
    await app?.close();
    await devApp?.close();
    await db?.drop();
  });

  it("refuses a teleport of 100 km in a minute and keeps the old cell", async () => {
    expect((await report(app, cookie, kyiv)).statusCode).toBe(200);
    await ago("1 minute");
    const far = offsetMeters(kyiv, 100_000, 270);
    const response = await report(app, cookie, far);
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ error: "impossible_movement" });
    expect(await storedCell()).toBe(cellOf(kyiv));

    const { rows } = await db.pool.query("SELECT * FROM movement_flags WHERE player_id = $1", [playerId]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ from_cell: cellOf(kyiv), to_cell: cellOf(far) });
    expect(Object.keys(rows[0])).not.toContain("lat");
  });

  it("accepts ordinary movement", async () => {
    await report(app, cookie, kyiv);
    await ago("1 minute");
    const walked = offsetMeters(kyiv, 90, 0);
    expect((await report(app, cookie, walked)).statusCode).toBe(200);
    expect(await storedCell()).toBe(cellOf(walked));
  });

  it("accepts the same 100 km after two hours on the road", async () => {
    await report(app, cookie, kyiv);
    await ago("2 hours");
    expect((await report(app, cookie, offsetMeters(kyiv, 100_000, 270))).statusCode).toBe(200);
  });

  it("lets the dev simulator teleport, and does not hold its jumps against the next GPS fix", async () => {
    await report(devApp, devCookie, kyiv, "simulator");
    const halych = { lat: 49.1247, lng: 24.7299 };
    expect((await report(devApp, devCookie, halych, "simulator")).statusCode).toBe(200);
    expect((await report(devApp, devCookie, kyiv, "gps")).statusCode).toBe(200);
    expect((await report(devApp, devCookie, halych, "gps")).statusCode).toBe(422);
  });
});
