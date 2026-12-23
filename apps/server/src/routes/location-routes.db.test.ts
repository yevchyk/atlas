import { cellOf, type LatLng, offsetMeters } from "@atlas/shared";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { loadConfig } from "../config";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";

/**
 * POST /location over HTTP with a database behind it. The movement rules are tested in
 * movement.db.test.ts and the storage in presence.db.test.ts; location.test.ts covers the route
 * without a database. Here: bad input and refusals change nothing, who gets a cell stored,
 * that a report can only move the player who sent it, and that responses leak no cells.
 */
const kyiv = { lat: 50.4501, lng: 30.5234 };
const lviv = { lat: 49.8397, lng: 24.0297 };

/** Bodies the route must refuse with 400 `invalid_location`. */
const BAD_BODIES: unknown[] = [
  {},
  { ...kyiv },
  { lat: kyiv.lat, source: "gps" },
  { lng: kyiv.lng, source: "gps" },
  { lat: "50.4501", lng: kyiv.lng, source: "gps" },
  { lat: null, lng: kyiv.lng, source: "gps" },
  { lat: kyiv.lat, lng: [30.5], source: "gps" },
  { lat: 90.0001, lng: kyiv.lng, source: "gps" },
  { lat: -91, lng: kyiv.lng, source: "gps" },
  { lat: kyiv.lat, lng: 180.5, source: "gps" },
  { lat: kyiv.lat, lng: -181, source: "gps" },
  { ...kyiv, source: "GPS" },
  { ...kyiv, source: "" },
  { ...kyiv, source: null },
  { ...kyiv, source: "gps", accuracy: -1 },
  { ...kyiv, source: "gps", accuracy: 10_001 },
  { ...kyiv, source: "gps", accuracy: "12" },
  [{ ...kyiv, source: "gps" }],
  "gps",
];

describe.skipIf(!hasTestDatabase)("POST /location over HTTP (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let devApp: FastifyInstance;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
    devApp = buildApp({ config: loadConfig({ ATLAS_DEV_MODE: "true" }), pool: db.pool });
    await Promise.all([app.ready(), devApp.ready()]);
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

  /** A logged-in player; `at` puts them in a cell as if an earlier GPS report had been accepted. */
  const newPlayer = async (name: string, at?: LatLng) => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [name]);
    const id = rows[0]?.id as string;
    if (at) await savePlayerCell(db.pool, id, at, "gps");
    const token = await createSession(db.pool, id);
    const report = (payload: unknown, on = app) =>
      on.inject({
        method: "POST",
        url: "/location",
        headers: { "content-type": "application/json" },
        payload: JSON.stringify(payload),
        cookies: { [SESSION_COOKIE]: token },
      });
    return { id, report };
  };

  /** Moves the stored report into the past, as if the player had not reported for a while. */
  const age = (playerId: string, interval: string) =>
    db.pool.query(`UPDATE player_location SET updated_at = now() - $2::interval WHERE player_id = $1`, [
      playerId,
      interval,
    ]);

  /** Everything POST /location may write. */
  const locationState = async () => {
    const { rows } = await db.pool.query(
      `SELECT
         (SELECT coalesce(json_agg(json_build_object('p', player_id, 'c', cell, 's', source, 'at', updated_at)
            ORDER BY player_id), '[]') FROM player_location) AS locations,
         (SELECT count(*)::int FROM movement_flags) AS flags`,
    );
    return rows[0];
  };

  const stored = async (playerId: string) =>
    (
      await db.pool.query<{ cell: string; source: string; updated_at: Date }>(
        "SELECT cell, source, updated_at FROM player_location WHERE player_id = $1",
        [playerId],
      )
    ).rows[0];

  const expectRefusal = (response: LightMyRequestResponse, status: number, error: string) => {
    expect({ status: response.statusCode, error: response.json().error }).toEqual({ status, error });
    expect(response.json().message).toEqual(expect.any(String));
  };

  it("refuses bad input with 400 and changes nothing, in production and in dev mode", async () => {
    const player = await newPlayer("Неуважний", kyiv);
    await age(player.id, "5 minutes");
    const before = await locationState();
    for (const on of [app, devApp]) {
      for (const body of BAD_BODIES) {
        const response = await player.report(body, on);
        expect({ body, status: response.statusCode }).toEqual({ body, status: 400 });
        expect(response.json().error).toBe("invalid_location");
      }
    }
    const broken = await app.inject({
      method: "POST",
      url: "/location",
      headers: { "content-type": "application/json" },
      payload: '{"lat": 50.45, "lng": ',
    });
    expect(broken.statusCode).toBe(400);
    expect(await locationState()).toEqual(before);
  });

  it("accepts coordinates exactly on the edges of the map and stores their cells", async () => {
    for (const point of [
      { lat: 90, lng: 0 },
      { lat: -90, lng: 0 },
      { lat: 0, lng: 180 },
      { lat: 0, lng: -180 },
    ]) {
      const player = await newPlayer("Мандрівник");
      const response = await player.report({ ...point, source: "gps", accuracy: 0 });
      expect(response.statusCode).toBe(200);
      expect((await stored(player.id))?.cell).toBe(cellOf(point));
    }
  });

  it("stores nothing for a report without a session or with an unknown one", async () => {
    const player = await newPlayer("Тутешній", kyiv);
    const before = await locationState();
    const anonymous = await app.inject({ method: "POST", url: "/location", payload: { ...lviv, source: "gps" } });
    expect(anonymous.statusCode).toBe(200);
    const forged = await app.inject({
      method: "POST",
      url: "/location",
      payload: { ...lviv, source: "gps" },
      cookies: { [SESSION_COOKIE]: "not-a-real-session" },
    });
    expect(forged.statusCode).toBe(200);
    expect(await locationState()).toEqual(before);
    expect((await stored(player.id))?.cell).toBe(cellOf(kyiv));
  });

  it("moves only the player who sent the report, whatever else the body says", async () => {
    const other = await newPlayer("Сусід", lviv);
    const otherBefore = await stored(other.id);
    const player = await newPlayer("Хитрун");
    const response = await player.report({
      ...kyiv,
      source: "gps",
      playerId: other.id,
      player_id: other.id,
      cell: cellOf(lviv),
      updatedAt: "2000-01-01T00:00:00Z",
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ accepted: true, lat: kyiv.lat, lng: kyiv.lng, source: "gps" });
    expect(await stored(player.id)).toMatchObject({ cell: cellOf(kyiv), source: "gps" });
    expect(await stored(other.id)).toEqual(otherBefore);
  });

  it("one player's last cell never counts against another player's first report", async () => {
    await newPlayer("Киянин", kyiv);
    const player = await newPlayer("Львів'янин");
    expect((await player.report({ ...lviv, source: "gps" })).statusCode).toBe(200);
    expect((await stored(player.id))?.cell).toBe(cellOf(lviv));
    expect((await locationState())?.flags).toBe(0);
  });

  it("refuses the simulator in production for a logged-in player and keeps the stored report", async () => {
    const player = await newPlayer("Симулянт", kyiv);
    await age(player.id, "3 minutes");
    const before = await locationState();
    expectRefusal(await player.report({ ...lviv, source: "simulator" }), 403, "simulator_disabled");
    expect(await locationState()).toEqual(before);
  });

  it("in dev mode the simulator stores the cell with source 'simulator'", async () => {
    const player = await newPlayer("Тестувальник", kyiv);
    expect((await player.report({ ...lviv, source: "simulator" }, devApp)).statusCode).toBe(200);
    expect(await stored(player.id)).toMatchObject({ cell: cellOf(lviv), source: "simulator" });
    expect((await locationState())?.flags).toBe(0);
  });

  it("a repeated report from the same cell refreshes the time, so presence stays fresh", async () => {
    const player = await newPlayer("Домосід", kyiv);
    await age(player.id, "10 minutes");
    const old = (await stored(player.id))?.updated_at as Date;
    expect((await player.report({ ...kyiv, source: "gps", accuracy: 8 })).statusCode).toBe(200);
    const now = await stored(player.id);
    expect(now?.cell).toBe(cellOf(kyiv));
    expect(now?.updated_at.getTime()).toBeGreaterThan(old.getTime() + 9 * 60 * 1000);
  });

  it("GPS jitter inside the slack is accepted at once; a 20 km jump at once is not", async () => {
    const player = await newPlayer("Тремтливий", kyiv);
    const nearby = offsetMeters(kyiv, 600, 90);
    expect((await player.report({ ...nearby, source: "gps" })).statusCode).toBe(200);
    expect((await stored(player.id))?.cell).toBe(cellOf(nearby));
    expectRefusal(
      await player.report({ ...offsetMeters(nearby, 20_000, 90), source: "gps" }),
      422,
      "impossible_movement",
    );
    expect((await stored(player.id))?.cell).toBe(cellOf(nearby));
  });

  it("a refused move keeps the old cell, source and time, logs each try, and does not lock the player out", async () => {
    const player = await newPlayer("Телепорт", kyiv);
    await age(player.id, "1 minute");
    const before = await stored(player.id);

    for (let i = 0; i < 2; i++) {
      const response = await player.report({ ...lviv, source: "gps" });
      expectRefusal(response, 422, "impossible_movement");
      expect(Object.keys(response.json()).sort()).toEqual(["error", "message"]);
      expect(response.body).not.toContain(cellOf(kyiv));
      expect(response.body).not.toContain(cellOf(lviv));
      expect(response.body).not.toContain(String(kyiv.lat));
    }
    expect(await stored(player.id)).toEqual(before);

    const { rows } = await db.pool.query("SELECT * FROM movement_flags WHERE player_id = $1", [player.id]);
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row).toMatchObject({ from_cell: cellOf(kyiv), to_cell: cellOf(lviv) });

    // The honest next fix, near where the player really is, goes through.
    const walked = offsetMeters(kyiv, 80, 180);
    expect((await player.report({ ...walked, source: "gps" })).statusCode).toBe(200);
    expect((await stored(player.id))?.cell).toBe(cellOf(walked));
  });

  it("a refused move is also refused in dev mode when the player's last report was real GPS", async () => {
    const player = await newPlayer("Розробник", kyiv);
    expectRefusal(await player.report({ ...lviv, source: "gps" }, devApp), 422, "impossible_movement");
    expect((await stored(player.id))?.cell).toBe(cellOf(kyiv));
  });
});
