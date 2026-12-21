import { fileURLToPath } from "node:url";
import {
  cellOf,
  cellsWithinRadius,
  isCell,
  type LatLng,
  type NearbyResponse,
  offsetMeters,
  periodBounds,
  WORLD_CELL_RESOLUTION,
} from "@atlas/shared";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { loadConfig } from "../config";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { currentPeriod, getObjectsAround, type NearbyObject } from "./generation";
import { hasOsm2pgsql, importOsm } from "./import";
import { loadObjectsConfig } from "./objects-config";

/**
 * The world routes over HTTP: terrain (/world/cells/:cell, /world/terrain), the Lab tools
 * (/dev/world/forbidden, /dev/world/objects), lairs (/world/lairs/:id, /dev/world/lairs/:id/clear)
 * and what a player sees (/world/nearby). The rules behind them are tested in terrain, forbidden,
 * generation, lairs and nearby .db.test.ts; here only the layer the client talks to: bad input,
 * dev gating, error codes, and that nothing about other players leaks.
 */
const fixture = fileURLToPath(new URL("../../test/fixtures/osm/liechtenstein-2013-08-03.osm.pbf", import.meta.url));
const osm2pgsqlAvailable = await hasOsm2pgsql();

const schaan = { lat: 47.1705, lng: 9.514 };
const vaduz = { lat: 47.1393, lng: 9.5228 };
const PERIOD = 20_431;
const periodHours = loadObjectsConfig().config.periodHours;

/** Query strings the area routes (terrain and both Lab tools) must refuse with 400. */
const BAD_AREA_QUERIES = [
  "",
  "lat=47.17",
  "lng=9.51",
  "lat=91&lng=9.51",
  "lat=-91&lng=9.51",
  "lat=47.17&lng=181",
  "lat=47.17&lng=-180.5",
  "lat=abc&lng=9.51",
  "lat=47.17&lng=nope",
  "lat=47.17&lng=9.51&radius=-1",
  "lat=47.17&lng=9.51&radius=1001",
  "lat=47.17&lng=9.51&radius=far",
];

describe.skipIf(!hasTestDatabase || !osm2pgsqlAvailable)(
  "world routes over HTTP (needs TEST_DATABASE_URL and osm2pgsql)",
  () => {
    let db: TestDatabase;
    let app: FastifyInstance;
    let devApp: FastifyInstance;
    let lairs: NearbyObject[] = [];
    let others: NearbyObject[] = [];

    beforeAll(async () => {
      db = await createTestDatabase();
      await importOsm(db.pool, db.url, fixture, true);
      app = buildApp({ config: loadConfig({}), pool: db.pool });
      devApp = buildApp({ config: loadConfig({ ATLAS_DEV_MODE: "true" }), pool: db.pool });
      await Promise.all([app.ready(), devApp.ready()]);
      const around = (await getObjectsAround(db.pool, schaan, 1500, currentPeriod())).objects;
      lairs = around.filter((o) => o.kind === "lair");
      others = around.filter((o) => o.kind !== "lair");
    }, 120_000);

    afterAll(async () => {
      await app?.close();
      await devApp?.close();
      await db?.drop();
    });

    /** A logged-in player; `at` puts them in a cell as if they had just sent POST /location. */
    const newPlayer = async (name: string, at?: LatLng) => {
      const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [
        name,
      ]);
      const id = rows[0]?.id as string;
      if (at) await savePlayerCell(db.pool, id, at, "gps");
      const token = await createSession(db.pool, id);
      const get = (url: string, on = app) => on.inject({ method: "GET", url, cookies: { [SESSION_COOKIE]: token } });
      const post = (url: string, payload?: object, on = app) =>
        on.inject({ method: "POST", url, payload, cookies: { [SESSION_COOKIE]: token } });
      return { id, get, post };
    };

    /** Everything a read-only world route must leave alone. */
    const playerState = async () => {
      const { rows } = await db.pool.query(
        `SELECT
           (SELECT coalesce(json_agg(json_build_object('p', player_id, 'c', cell, 'at', updated_at) ORDER BY player_id), '[]')
              FROM player_location) AS locations,
           (SELECT coalesce(json_agg(json_build_object('p', player_id, 'w', window_index, 'o', object_ids) ORDER BY player_id), '[]')
              FROM player_views) AS views,
           (SELECT count(*)::int FROM world_object_state) AS cleared`,
      );
      return rows[0];
    };

    const expectRefusal = (response: LightMyRequestResponse, status: number, error: string) => {
      expect({ status: response.statusCode, error: response.json().error }).toEqual({ status, error });
      expect(response.json().message).toEqual(expect.any(String));
    };

    /** Keys anywhere in a JSON body. */
    const keysOf = (value: unknown): string[] => {
      if (Array.isArray(value)) return value.flatMap(keysOf);
      if (value && typeof value === "object") {
        return Object.entries(value).flatMap(([key, inner]) => [key, ...keysOf(inner)]);
      }
      return [];
    };

    it("terrain is public: no login needed, the same answer in dev and production", async () => {
      const cell = cellOf(vaduz);
      const anonymous = await app.inject({ method: "GET", url: `/world/cells/${cell}` });
      const garbageCookie = await app.inject({
        method: "GET",
        url: `/world/cells/${cell}`,
        cookies: { [SESSION_COOKIE]: "not-a-session" },
      });
      const dev = await devApp.inject({ method: "GET", url: `/world/cells/${cell}` });
      expect(anonymous.statusCode).toBe(200);
      expect(anonymous.json()).toMatchObject({ cell, terrain: expect.any(String) });
      expect(garbageCookie.json()).toEqual(anonymous.json());
      expect(dev.json()).toEqual(anonymous.json());

      const area = await app.inject({ method: "GET", url: `/world/terrain?lat=${vaduz.lat}&lng=${vaduz.lng}` });
      expect(area.statusCode).toBe(200);
      expect(area.json().cells.find((c: { cell: string }) => c.cell === cell)).toEqual(anonymous.json());
    });

    it("/world/cells/:cell refuses anything but a world-resolution H3 cell with 400", async () => {
      const coarse = cellOf(vaduz, WORLD_CELL_RESOLUTION - 2);
      const fine = cellOf(vaduz, WORLD_CELL_RESOLUTION + 1);
      for (const bad of ["nope", "0", "ffffffffffffffff", coarse, fine, `${cellOf(vaduz)}x`, "%20"]) {
        const response = await app.inject({ method: "GET", url: `/world/cells/${bad}` });
        expect({ bad, status: response.statusCode }).toEqual({ bad, status: 400 });
        expectRefusal(response, 400, "invalid_cell");
      }
      const { rows } = await db.pool.query<{ cell: string }>("SELECT cell FROM world_cells");
      expect(rows.map((r) => r.cell).filter((c) => !isCell(c, WORLD_CELL_RESOLUTION))).toEqual([]);
    });

    it("/world/terrain refuses bad positions and radii with 400, and defaults the radius to 300 m", async () => {
      for (const query of BAD_AREA_QUERIES) {
        const response = await app.inject({ method: "GET", url: `/world/terrain?${query}` });
        expect({ query, status: response.statusCode }).toEqual({ query, status: 400 });
        expectRefusal(response, 400, "invalid_query");
      }

      const url = (radius?: number) =>
        `/world/terrain?lat=${vaduz.lat}&lng=${vaduz.lng}${radius === undefined ? "" : `&radius=${radius}`}`;
      const cellsOf = async (radius?: number) =>
        ((await app.inject({ method: "GET", url: url(radius) })).json().cells as Array<{ cell: string }>).map(
          (c) => c.cell,
        );

      expect(await cellsOf()).toEqual(cellsWithinRadius(vaduz, 300));
      expect(await cellsOf(0)).toEqual(cellsWithinRadius(vaduz, 0));
      expect((await cellsOf(0))[0]).toBe(cellOf(vaduz));
      const widest = await cellsOf(1000);
      expect(widest).toEqual(cellsWithinRadius(vaduz, 1000));
      expect(new Set(widest).size).toBe(widest.length);
    }, 60_000);

    it("the Lab tools are a 404 outside dev mode, even for a logged-in player", async () => {
      const player = await newPlayer("Цікавий", schaan);
      const lair = lairs[0] as NearbyObject;
      const before = await playerState();
      for (const url of [
        `/dev/world/forbidden?lat=${schaan.lat}&lng=${schaan.lng}`,
        `/dev/world/objects?lat=${schaan.lat}&lng=${schaan.lng}`,
        "/dev/world/objects?lat=abc",
      ]) {
        expectRefusal(await app.inject({ method: "GET", url }), 404, "not_found");
        expectRefusal(await player.get(url), 404, "not_found");
      }
      expectRefusal(await app.inject({ method: "POST", url: `/dev/world/lairs/${lair.id}/clear` }), 404, "not_found");
      expectRefusal(await player.post(`/dev/world/lairs/${lair.id}/clear`), 404, "not_found");
      expect(await playerState()).toEqual(before);
      expect((await app.inject({ method: "GET", url: `/world/lairs/${lair.id}` })).json().lair.cleared).toBe(false);
    });

    it("the Lab tools refuse bad queries with 400 in dev mode", async () => {
      for (const route of ["/dev/world/forbidden", "/dev/world/objects"]) {
        for (const query of BAD_AREA_QUERIES) {
          const response = await devApp.inject({ method: "GET", url: `${route}?${query}` });
          expect({ route, query, status: response.statusCode }).toEqual({ route, query, status: 400 });
          expectRefusal(response, 400, "invalid_query");
        }
      }
      for (const period of ["-1", "1.5", "soon"]) {
        const response = await devApp.inject({
          method: "GET",
          url: `/dev/world/objects?lat=${schaan.lat}&lng=${schaan.lng}&period=${period}`,
        });
        expect({ period, status: response.statusCode }).toEqual({ period, status: 400 });
        expectRefusal(response, 400, "invalid_query");
      }
    });

    it("/dev/world/forbidden caps the radius at 700 m and shows shapes and sample points per cell", async () => {
      const response = await devApp.inject({
        method: "GET",
        url: `/dev/world/forbidden?lat=${vaduz.lat}&lng=${vaduz.lng}&radius=1000`,
      });
      expect(response.statusCode).toBe(200);
      const cells = response.json().cells as Array<{ cell: string; shapes: unknown[]; points: LatLng[] }>;
      expect(cells.map((c) => c.cell)).toEqual(cellsWithinRadius(vaduz, 700));
      for (const cell of cells) {
        expect(Array.isArray(cell.shapes)).toBe(true);
        expect(cell.points.length).toBeLessThanOrEqual(3);
        for (const point of cell.points) expect(cellOf(point)).toBe(cell.cell);
      }
    }, 60_000);

    it("/dev/world/objects lists a period's objects, deterministically, inside the cells it names", async () => {
      const url = `/dev/world/objects?lat=${schaan.lat}&lng=${schaan.lng}&radius=500&period=${PERIOD}`;
      const first = await devApp.inject({ method: "GET", url });
      const second = await devApp.inject({ method: "GET", url });
      expect(first.statusCode).toBe(200);
      const body = first.json();
      expect(second.json().objects).toEqual(body.objects);
      expect(body.period).toBe(PERIOD);
      expect(body.currentPeriod).toBe(currentPeriod());
      expect(new Date(body.periodEndsAt).getTime()).toBe(periodBounds(PERIOD, periodHours).end);

      const cells = body.cells as Array<{ cell: string; count: number }>;
      expect(cells.map((c) => c.cell)).toEqual(cellsWithinRadius(schaan, 500));
      const objects = body.objects as NearbyObject[];
      expect(objects.length).toBe(cells.reduce((sum, c) => sum + c.count, 0));
      for (const object of objects) {
        expect(object.period).toBe(PERIOD);
        expect(cells.map((c) => c.cell)).toContain(object.cell);
      }
      const distances = objects.map((o) => o.distance);
      expect(distances).toEqual([...distances].sort((a, b) => a - b));

      // Without a period or radius: the current period and 300 m.
      const now = await devApp.inject({ method: "GET", url: `/dev/world/objects?lat=${schaan.lat}&lng=${schaan.lng}` });
      expect(now.json().period).toBe(currentPeriod());
      expect(now.json().cells.map((c: { cell: string }) => c.cell)).toEqual(cellsWithinRadius(schaan, 300));
    }, 60_000);

    // Known bug: the area query uses z.coerce.number(), so an empty value becomes 0 instead of a 400.
    // `lat=&lng=` is read as the point 0,0 (terrain of the Gulf of Guinea; /world/nearby answers
    // 409 location_mismatch), and `radius=` as 0 m instead of the 300 m default. Not a cheat: the
    // presence check still holds. Fix: refuse empty strings before coercing (e.g. z.string().min(1)
    // piped into z.coerce.number()).
    it.fails("empty lat, lng or radius are refused with 400, not read as 0", async () => {
      const player = await newPlayer("Порожній", schaan);
      for (const query of ["lat=&lng=", `lat=${schaan.lat}&lng=`, `lat=${schaan.lat}&lng=${schaan.lng}&radius=`]) {
        expectRefusal(await app.inject({ method: "GET", url: `/world/terrain?${query}` }), 400, "invalid_query");
      }
      expectRefusal(await player.get("/world/nearby?lat=&lng="), 400, "invalid_query");
    });

    // Known bug (dev only): `period` has no upper bound, and world_cell_generations.period is an integer,
    // so a period past 2^31 reaches PostgreSQL and comes back as a 500 with the raw database error.
    // `period=` (empty) is read as period 0, like the coordinates above. Fix: cap period (for example
    // at currentPeriod() + a few) and refuse empty values.
    it.fails("/dev/world/objects refuses a period the database cannot store with 400, not 500", async () => {
      for (const period of ["3000000000", "1e12", ""]) {
        const response = await devApp.inject({
          method: "GET",
          url: `/dev/world/objects?lat=${schaan.lat}&lng=${schaan.lng}&period=${period}`,
        });
        expect({ period, status: response.statusCode }).toEqual({ period, status: 400 });
      }
    });

    it("/world/lairs/:id serves only lairs: unknown ids and other objects are a 404", async () => {
      expect(lairs.length).toBeGreaterThan(1);
      expect(others.length).toBeGreaterThan(0);
      for (const id of [
        "nope",
        "",
        "%27%20OR%201%3D1",
        (others[0] as NearbyObject).id,
        `${(lairs[0] as NearbyObject).id}x`,
      ]) {
        const response = await app.inject({ method: "GET", url: `/world/lairs/${id}` });
        expect({ id, status: response.statusCode }).toEqual({ id, status: 404 });
      }
      expectRefusal(await app.inject({ method: "GET", url: "/world/lairs/nope" }), 404, "not_found");

      const lair = lairs[0] as NearbyObject;
      const response = await app.inject({ method: "GET", url: `/world/lairs/${lair.id}` });
      expect(response.statusCode).toBe(200);
      const view = response.json().lair;
      expect(view).toMatchObject({ id: lair.id, cell: lair.cell, level: lair.level, cleared: false });
      expect(view.stacks.length).toBeGreaterThan(0);
      for (const stack of view.stacks) {
        expect(stack.count).toBeGreaterThan(0);
        expect(stack.count).toBeLessThanOrEqual(stack.cap);
      }
      // Who cleared a lair is nobody's business.
      expect(keysOf(response.json())).not.toContain("clearedBy");
      expect(keysOf(response.json())).not.toContain("cleared_by");
    });

    it("the dev clear works once, 404s for unknown ids and non-lairs, and hides the lair from the Lab list", async () => {
      const player = await newPlayer("Мисливець", schaan);
      const lair = lairs[1] as NearbyObject;

      expectRefusal(await player.post("/dev/world/lairs/nope/clear", undefined, devApp), 404, "not_found");
      expectRefusal(
        await player.post(`/dev/world/lairs/${(others[0] as NearbyObject).id}/clear`, undefined, devApp),
        404,
        "not_found",
      );
      const { rows: none } = await db.pool.query("SELECT 1 FROM world_object_state WHERE object_id = $1", [
        (others[0] as NearbyObject).id,
      ]);
      expect(none).toEqual([]);

      const first = await player.post(`/dev/world/lairs/${lair.id}/clear`, undefined, devApp);
      expect(first.statusCode).toBe(200);
      expect(first.json()).toEqual({ cleared: true });
      const again = await player.post(`/dev/world/lairs/${lair.id}/clear`, undefined, devApp);
      expect(again.json()).toEqual({ cleared: false });

      const { rows } = await db.pool.query<{ cleared_by: string | null }>(
        "SELECT cleared_by FROM world_object_state WHERE object_id = $1",
        [lair.id],
      );
      expect(rows).toEqual([{ cleared_by: player.id }]);
      expect((await app.inject({ method: "GET", url: `/world/lairs/${lair.id}` })).json().lair.cleared).toBe(true);

      const listed = await devApp.inject({
        method: "GET",
        url: `/dev/world/objects?lat=${schaan.lat}&lng=${schaan.lng}&radius=1000`,
      });
      expect(listed.json().objects.map((o: { id: string }) => o.id)).not.toContain(lair.id);
    }, 60_000);

    it("/world/nearby: login first, then a valid position, and a refusal changes nothing", async () => {
      for (const cookies of [undefined, { [SESSION_COOKIE]: "not-a-session" }]) {
        const response = await app.inject({
          method: "GET",
          url: `/world/nearby?lat=${schaan.lat}&lng=${schaan.lng}`,
          cookies,
        });
        expectRefusal(response, 401, "unauthorized");
      }

      const player = await newPlayer("Блукач", schaan);
      const before = await playerState();
      for (const query of ["", "lat=47.17", "lng=9.51", "lat=91&lng=9.51", "lat=47.17&lng=200", "lat=a&lng=b"]) {
        const response = await player.get(`/world/nearby?${query}`);
        expect({ query, status: response.statusCode }).toEqual({ query, status: 400 });
        expectRefusal(response, 400, "invalid_query");
      }
      expect(await playerState()).toEqual(before);
    });

    it("/world/nearby trusts the server's record: no record, a stale one or a far query is a 409", async () => {
      const stranger = await newPlayer("Новенький");
      expectRefusal(await stranger.get(`/world/nearby?lat=${schaan.lat}&lng=${schaan.lng}`), 409, "location_required");

      const walker = await newPlayer("Ходок", schaan);
      const far = offsetMeters(schaan, 5000, 0);
      const mismatch = await walker.get(`/world/nearby?lat=${far.lat}&lng=${far.lng}`);
      expectRefusal(mismatch, 409, "location_mismatch");
      // The refusal must not tell where the server thinks the player is.
      expect(JSON.stringify(mismatch.json())).not.toContain(cellOf(schaan));
      expect(keysOf(mismatch.json()).filter((k) => ["cell", "lat", "lng"].includes(k))).toEqual([]);

      await db.pool.query("UPDATE player_location SET updated_at = now() - interval '1 hour' WHERE player_id = $1", [
        walker.id,
      ]);
      expectRefusal(await walker.get(`/world/nearby?lat=${schaan.lat}&lng=${schaan.lng}`), 409, "location_required");
      const { rows } = await db.pool.query("SELECT 1 FROM player_views WHERE player_id = $1", [walker.id]);
      expect(rows).toEqual([]);
    });

    it("/world/nearby shows objects only, never other players, and each player gets their own view", async () => {
      const alice = await newPlayer("Аліса", schaan);
      const bob = await newPlayer("Богдан", offsetMeters(schaan, 200, 90));

      const seen = await alice.get(`/world/nearby?lat=${schaan.lat}&lng=${schaan.lng}`);
      expect(seen.statusCode).toBe(200);
      const body = seen.json() as NearbyResponse;
      expect(body.objects.length).toBeGreaterThan(0);
      const text = JSON.stringify(body);
      for (const id of [alice.id, bob.id]) expect(text).not.toContain(id);
      expect(keysOf(body).filter((k) => /player|owner/i.test(k))).toEqual([]);

      const { rows } = await db.pool.query<{ player_id: string }>(
        "SELECT player_id FROM player_views WHERE player_id = ANY($1::uuid[])",
        [[alice.id, bob.id]],
      );
      expect(rows.map((r) => r.player_id)).toEqual([alice.id]);
    }, 60_000);
  },
);
