import { fileURLToPath } from "node:url";
import { cellOf, type LatLng, type NearbyResponse, offsetMeters } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { listCards } from "../cards/service";
import { loadConfig } from "../config";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { hasOsm2pgsql, importOsm } from "./import";
import { getNearby } from "./nearby";
import { loadNearbyConfig } from "./nearby-config";

const fixture = fileURLToPath(new URL("../../test/fixtures/osm/liechtenstein-2013-08-03.osm.pbf", import.meta.url));
const osm2pgsqlAvailable = await hasOsm2pgsql();

const schaan = { lat: 47.1705, lng: 9.514 };
const ruggell = { lat: 47.2398, lng: 9.5263 }; // ~8 km north

describe.skipIf(!hasTestDatabase || !osm2pgsqlAvailable)(
  "GET /world/nearby (needs TEST_DATABASE_URL and osm2pgsql)",
  () => {
    let db: TestDatabase;
    let app: FastifyInstance;
    let cookie = "";
    let playerId = "";
    const N = loadNearbyConfig().count;

    const report = (point: LatLng) =>
      app.inject({ method: "POST", url: "/location", headers: { cookie }, payload: { ...point, source: "gps" } });
    const nearby = (point: LatLng, withCookie = true) =>
      app.inject({
        method: "GET",
        url: `/world/nearby?lat=${point.lat}&lng=${point.lng}`,
        headers: withCookie ? { cookie } : {},
      });

    beforeAll(async () => {
      db = await createTestDatabase();
      await importOsm(db.pool, db.url, fixture, true);
      app = buildApp({ config: loadConfig({}), pool: db.pool });
      const registered = await app.inject({
        method: "POST",
        url: "/auth/register",
        payload: { email: "walker@test.dev", password: "correct horse battery", name: "Мандрівник" },
      });
      const setCookie = registered.headers["set-cookie"];
      cookie = ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";
      playerId = (registered.json() as { player: { id: string } }).player.id;
    }, 120_000);

    // Each test starts from "no known position", so the movement check (M10) never sees jumps between tests.
    beforeEach(async () => {
      await db.pool.query("DELETE FROM player_location WHERE player_id = $1", [playerId]);
    });

    afterAll(async () => {
      await app?.close();
      await db?.drop();
    });

    it("needs a login", async () => {
      expect((await nearby(schaan, false)).statusCode).toBe(401);
    });

    it("needs a reported location first", async () => {
      const response = await nearby(schaan);
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ error: "location_required" });
    });

    it("stores only the player's current cell, never coordinates", async () => {
      expect((await report(schaan)).statusCode).toBe(200);
      const { rows } = await db.pool.query("SELECT * FROM player_location WHERE player_id = $1", [playerId]);
      expect(rows).toHaveLength(1);
      expect(Object.keys(rows[0]).sort()).toEqual(["cell", "player_id", "source", "updated_at"]);
      expect(rows[0].cell).toBe(cellOf(schaan));
    });

    it("returns at most N objects, nearest first", async () => {
      await report(schaan);
      const response = await nearby(schaan);
      expect(response.statusCode).toBe(200);
      const body = response.json() as NearbyResponse;
      expect(body.objects.length).toBeLessThanOrEqual(N);
      expect(body.objects.length).toBe(N); // Schaan is dense enough to fill the set
      const distances = body.objects.map((o) => o.distance);
      expect(distances).toEqual([...distances].sort((a, b) => a - b));
      expect(new Date(body.refreshesAt).getTime()).toBeGreaterThan(Date.now());
    }, 60_000);

    it("keeps the same set while the player walks around within the window", async () => {
      await report(schaan);
      const before = (await nearby(schaan)).json() as NearbyResponse;
      const walked = offsetMeters(schaan, 400, 45);
      await report(walked);
      const after = (await nearby(walked)).json() as NearbyResponse;
      expect(after.objects.map((o) => o.id).sort()).toEqual(before.objects.map((o) => o.id).sort());
      expect(after.objects.map((o) => o.distance)).not.toEqual(before.objects.map((o) => o.distance));
    });

    it("rebuilds the set after a long trip", async () => {
      await report(schaan);
      const before = (await nearby(schaan)).json() as NearbyResponse;
      // Half an hour on a bike: the movement check (M10) would refuse 8 km in no time.
      await db.pool.query(
        "UPDATE player_location SET updated_at = now() - interval '30 minutes' WHERE player_id = $1",
        [playerId],
      );
      await report(ruggell);
      const after = (await nearby(ruggell)).json() as NearbyResponse;
      expect(after.objects.length).toBeLessThanOrEqual(N);
      const shared = after.objects.filter((o) => before.objects.some((b) => b.id === o.id));
      expect(shared).toEqual([]);
    }, 60_000);

    it("rebuilds the set when the window ends", async () => {
      await getNearby(db.pool, playerId, schaan);
      const first = await db.pool.query("SELECT window_index FROM player_views WHERE player_id = $1", [playerId]);
      const later = Date.now() + loadNearbyConfig().windowHours * 3_600_000;
      await getNearby(db.pool, playerId, schaan, later);
      const second = await db.pool.query("SELECT window_index FROM player_views WHERE player_id = $1", [playerId]);
      expect(second.rows[0].window_index).toBe(first.rows[0].window_index + 1);
    }, 60_000);

    it("refuses a position far from the last reported cell", async () => {
      await report(schaan);
      const response = await nearby(ruggell);
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ error: "location_mismatch" });
    });

    it("refuses a stale location", async () => {
      await report(schaan);
      await db.pool.query("UPDATE player_location SET updated_at = now() - interval '1 hour' WHERE player_id = $1", [
        playerId,
      ]);
      const response = await nearby(schaan);
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ error: "location_required" });
    });

    it("shows more points to a player with a Traveller hero, at once", async () => {
      await report(schaan);
      expect(((await nearby(schaan)).json() as NearbyResponse).objects).toHaveLength(N);
      await listCards(db.pool, playerId);
      await db.pool.query(
        `INSERT INTO heroes (card_id, player_id, level, promoted_at, skills)
         SELECT id, player_id, 2, now(), '{"far-sight": 2}' FROM player_cards
         WHERE player_id = $1 AND kind = 'permanent' LIMIT 1`,
        [playerId],
      );
      // The same window: the view made for N points is made again for N + 4.
      expect(((await nearby(schaan)).json() as NearbyResponse).objects).toHaveLength(N + 4);
      await db.pool.query("DELETE FROM heroes WHERE player_id = $1", [playerId]);
    }, 60_000);
  },
);
