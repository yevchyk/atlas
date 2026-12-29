import { fileURLToPath } from "node:url";
import { cellOf, type LatLng, offsetMeters, periodOf } from "@atlas/shared";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { devClockOffsetMs, setDevClockOffset } from "../clock";
import { loadConfig } from "../config";
import { auditWallet, changeWallet, getBalances, getLedger } from "../economy/wallet";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { productiveSpot, spotsAround } from "../test/outpost-spots";
import { hasOsm2pgsql, importOsm } from "../world/import";
import { loadObjectsConfig } from "../world/objects-config";
import { loadOutpostConfig } from "./config";

/**
 * The outpost routes over HTTP: what the client sees when it sends bad input, when the game says no,
 * and what /outposts tells about other players. The game rules behind them are tested in
 * outposts.db.test.ts; here only the layer the client talks to, plus the dev clock that the Lab
 * uses to watch storage grow.
 */
const fixture = fileURLToPath(new URL("../../test/fixtures/osm/liechtenstein-2013-08-03.osm.pbf", import.meta.url));
const osm2pgsqlAvailable = await hasOsm2pgsql();

const vaduz = { lat: 47.1393, lng: 9.5228 };
const schaan = { lat: 47.1705, lng: 9.514 };
const HOUR = 3_600_000;

type Method = "GET" | "POST";

describe.skipIf(!hasTestDatabase || !osm2pgsqlAvailable)(
  "outpost routes over HTTP (needs TEST_DATABASE_URL and osm2pgsql)",
  () => {
    let db: TestDatabase;
    let app: FastifyInstance;
    let devApp: FastifyInstance;
    const config = loadOutpostConfig();
    let nextSpot = 0;
    // Spots whose outposts produce now and 5 game hours later (objects are redrawn every period).
    let farCollector: LatLng = schaan;
    let patient: LatLng = vaduz;

    beforeAll(async () => {
      db = await createTestDatabase();
      await importOsm(db.pool, db.url, fixture, true);
      const { periodHours } = loadObjectsConfig().config;
      const periods = [periodOf(Date.now(), periodHours), periodOf(Date.now() + 5 * HOUR, periodHours)];
      farCollector = await productiveSpot(db.pool, spotsAround(schaan), periods);
      patient = await productiveSpot(db.pool, spotsAround(vaduz, 600), periods);
      app = buildApp({ config: loadConfig({}), pool: db.pool });
      devApp = buildApp({ config: loadConfig({ ATLAS_DEV_MODE: "true" }), pool: db.pool });
      await Promise.all([app.ready(), devApp.ready()]);
    }, 120_000);

    afterEach(() => setDevClockOffset(0));

    afterAll(async () => {
      setDevClockOffset(0);
      await app?.close();
      await devApp?.close();
      await db?.drop();
    });

    /** A fresh spot in its own cell, inside the Liechtenstein extract (south of Vaduz, 700 m apart). */
    const freshSpot = (): LatLng => offsetMeters(vaduz, 1200 + 700 * nextSpot++, 200);

    /** A logged-in player standing at `at` (a fresh cell unless given). */
    const newPlayer = async (name: string, at: LatLng = freshSpot()) => {
      const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [
        name,
      ]);
      const id = rows[0]?.id as string;
      await savePlayerCell(db.pool, id, at, "gps");
      const token = await createSession(db.pool, id);
      const call = (method: Method, url: string, payload?: object, on = app): Promise<LightMyRequestResponse> =>
        on.inject({ method, url, payload, cookies: { [SESSION_COOKIE]: token } });
      const standAt = (point: LatLng) => savePlayerCell(db.pool, id, point, "gps");
      const outposts = async () => (await call("GET", "/outposts")).json().outposts as Array<{ id: string }>;
      return { id, at, call, standAt, outposts };
    };

    const outpostCount = async (playerId: string) =>
      (await db.pool.query<{ n: number }>("SELECT count(*)::int AS n FROM outposts WHERE owner_id = $1", [playerId]))
        .rows[0]?.n;

    const expectRefusal = (response: LightMyRequestResponse, status: number, error: string) => {
      expect({ status: response.statusCode, error: response.json().error }).toEqual({ status, error });
      expect(response.json().message).toEqual(expect.any(String));
    };

    it("needs a login for collecting too, and changes nothing", async () => {
      const owner = await newPlayer("Власник");
      const placed = await owner.call("POST", "/outposts", owner.at);
      expect(placed.statusCode).toBe(201);
      const id = placed.json().outpost.id as string;

      const anonymous = await app.inject({ method: "POST", url: `/outposts/${id}/collect` });
      expect(anonymous.statusCode).toBe(401);
      expect(anonymous.json()).toMatchObject({ error: "unauthorized" });
      const stranger = await app.inject({
        method: "POST",
        url: `/outposts/${id}/collect`,
        cookies: { [SESSION_COOKIE]: "not-a-session" },
      });
      expect(stranger.statusCode).toBe(401);
      expect(await getLedger(db.pool, owner.id)).toEqual([]);
    }, 60_000);

    it("bad coordinates are a 400 and place nothing", async () => {
      const player = await newPlayer("Неуважний");
      const cases: Array<object | undefined> = [
        undefined,
        {},
        { lat: player.at.lat },
        { lng: player.at.lng },
        { lat: 91, lng: player.at.lng },
        { lat: -91, lng: player.at.lng },
        { lat: player.at.lat, lng: 181 },
        { lat: "north", lng: player.at.lng },
        { lat: { value: 47 }, lng: player.at.lng },
      ];
      for (const payload of cases) {
        const response = await player.call("POST", "/outposts", payload);
        expect({ payload, status: response.statusCode }).toEqual({ payload, status: 400 });
        expect(response.json()).toMatchObject({ error: "invalid_input", message: expect.any(String) });
      }
      expect(await outpostCount(player.id)).toBe(0);
      expect(await getLedger(db.pool, player.id)).toEqual([]);
    });

    // Was a 403 too_far: z.coerce.number() turned null, "", false into 0 and [47.1] into 47.1.
    // The body now takes numbers only, as POST /location does.
    it("null, empty, boolean or array coordinates are a 400, not a point at 0,0", async () => {
      const player = await newPlayer("Порожні координати");
      for (const payload of [
        { lat: null, lng: null },
        { lat: "", lng: "" },
        { lat: true, lng: false },
        { lat: [player.at.lat], lng: [player.at.lng] },
      ]) {
        const response = await player.call("POST", "/outposts", payload);
        expect({ payload, status: response.statusCode }).toEqual({ payload, status: 400 });
      }
    });

    it("a malformed, unknown or someone else's outpost id is a 404 and collects nothing", async () => {
      const owner = await newPlayer("Господар");
      const placed = await owner.call("POST", "/outposts", owner.at);
      const id = placed.json().outpost.id as string;
      setDevClockOffset(6 * HOUR);

      const thief = await newPlayer("Чужинець", owner.at);
      for (const url of [
        "/outposts/nope/collect",
        "/outposts/123/collect",
        `/outposts/${id.toUpperCase()}x/collect`,
        "/outposts/00000000-0000-4000-8000-000000000000/collect",
        `/outposts/${id}/collect`,
      ]) {
        const response = await thief.call("POST", url);
        expect({ url, status: response.statusCode }).toEqual({ url, status: 404 });
        expect(response.json()).toMatchObject({ error: "not_found" });
      }
      expect(await getLedger(db.pool, thief.id)).toEqual([]);
      expect(await getLedger(db.pool, owner.id)).toEqual([]);
      // The owner's storage is still there to collect.
      const [mine] = (await owner.call("GET", "/outposts")).json().outposts;
      expect(Object.keys(mine.ready).length).toBeGreaterThan(0);
    }, 60_000);

    it("placing: the game's refusals reach the client with the right status and change nothing", async () => {
      const player = await newPlayer("Мандрівник");
      const here = player.at;

      // Never reported a position.
      await db.pool.query("DELETE FROM player_location WHERE player_id = $1", [player.id]);
      expectRefusal(await player.call("POST", "/outposts", here), 409, "location_required");

      // Reported, but too long ago (real time, so the dev clock does not help).
      await player.standAt(here);
      await db.pool.query("UPDATE player_location SET updated_at = now() - interval '1 hour' WHERE player_id = $1", [
        player.id,
      ]);
      expectRefusal(await player.call("POST", "/outposts", here), 409, "location_required");

      // Standing in another cell: you can only place where you stand.
      await player.standAt(here);
      const elsewhere = offsetMeters(here, 2000, 90);
      expect(cellOf(elsewhere)).not.toBe(cellOf(here));
      expectRefusal(await player.call("POST", "/outposts", elsewhere), 403, "too_far");

      expect(await outpostCount(player.id)).toBe(0);
      expect(await getLedger(db.pool, player.id)).toEqual([]);

      // Someone already has this cell.
      const first = await newPlayer("Перший тут", here);
      expect((await first.call("POST", "/outposts", here)).statusCode).toBe(201);
      expectRefusal(await player.call("POST", "/outposts", here), 409, "cell_taken");
      expect(await outpostCount(player.id)).toBe(0);
    }, 60_000);

    it("placing: the first is free, the next costs, then the limit; refusals say what is missing", async () => {
      const player = await newPlayer("Будівничий");
      const { gold = 0, wood = 0 } = config.cost;
      const first = await player.call("POST", "/outposts", player.at);
      expect(first.statusCode).toBe(201);
      expect(first.json().outpost).toMatchObject({ cell: cellOf(player.at), stored: {}, caps: config.storageCap });
      expect(Object.values(await getBalances(db.pool, player.id)).every((v) => v === 0)).toBe(true);

      const second = freshSpot();
      await player.standAt(second);
      const poor = await player.call("POST", "/outposts", second);
      expectRefusal(poor, 409, "insufficient_resources");
      expect(poor.json().missing).toMatchObject(config.cost);
      expect(await outpostCount(player.id)).toBe(1);
      expect(Object.values(await getBalances(db.pool, player.id)).every((v) => v === 0)).toBe(true);

      await changeWallet(
        db.pool,
        player.id,
        { gold: 3 * gold, wood: 3 * wood },
        {
          reason: "dev_grant",
        },
      );
      expect((await player.call("POST", "/outposts", second)).statusCode).toBe(201);
      const third = freshSpot();
      await player.standAt(third);
      expect((await player.call("POST", "/outposts", third)).statusCode).toBe(201);
      expect(await getBalances(db.pool, player.id)).toMatchObject({ gold: gold, wood: wood });

      const fourth = freshSpot();
      await player.standAt(fourth);
      expectRefusal(await player.call("POST", "/outposts", fourth), 409, "limit_reached");
      expect(await outpostCount(player.id)).toBe(config.maxPerPlayer);
      expect(await getBalances(db.pool, player.id)).toMatchObject({ gold: gold, wood: wood });
      expect(await auditWallet(db.pool, player.id)).toEqual([]);
    }, 120_000);

    it("collecting: only near the outpost, with a fresh position", async () => {
      const player = await newPlayer("Збирач далеко", farCollector);
      const id = (await player.call("POST", "/outposts", farCollector)).json().outpost.id as string;
      setDevClockOffset(5 * HOUR);

      await player.standAt(offsetMeters(farCollector, 6000, 180));
      expectRefusal(await player.call("POST", `/outposts/${id}/collect`), 403, "too_far");

      await player.standAt(farCollector);
      await db.pool.query("UPDATE player_location SET updated_at = now() - interval '1 hour' WHERE player_id = $1", [
        player.id,
      ]);
      expectRefusal(await player.call("POST", `/outposts/${id}/collect`), 409, "location_required");
      expect(await getLedger(db.pool, player.id)).toEqual([]);

      // Back in the cell: storage is collected (the refusals did not reset it).
      await player.standAt(farCollector);
      const collected = await player.call("POST", `/outposts/${id}/collect`);
      expect(collected.statusCode).toBe(200);
      expect(Object.keys(collected.json().collected).length).toBeGreaterThan(0);
    }, 60_000);

    it("storage grows with game time and collecting moves whole units into the wallet", async () => {
      const player = await newPlayer("Терплячий", patient);
      const placed = await player.call("POST", "/outposts", patient);
      expect(placed.statusCode).toBe(201);
      const id = placed.json().outpost.id as string;
      expect(Object.keys(placed.json().outpost.rates).length).toBeGreaterThan(0);

      // The Lab moves the clock forward through the dev route.
      const moved = await player.call("POST", "/dev/clock", { offsetHours: 5 }, devApp);
      expect(moved.statusCode).toBe(200);

      const listed = await player.call("GET", "/outposts");
      expect(listed.statusCode).toBe(200);
      // /outposts reports game time, which is now ~5 hours ahead of the wall clock.
      expect(Date.parse(listed.json().now) - Date.now()).toBeGreaterThan(5 * HOUR - 60_000);
      const [view] = listed.json().outposts;
      expect(view.id).toBe(id);
      expect(Object.keys(view.ready).length).toBeGreaterThan(0);
      for (const [resource, amount] of Object.entries(view.stored as Record<string, number>)) {
        expect(amount).toBeLessThanOrEqual(config.storageCap[resource as "gold"] ?? 0);
        expect(view.ready[resource] ?? 0).toBe(Math.floor(amount));
      }

      const collect = await player.call("POST", `/outposts/${id}/collect`);
      expect(collect.statusCode).toBe(200);
      const { collected, outpost } = collect.json();
      expect(collected).toEqual(view.ready);
      expect(outpost.ready).toEqual({});
      for (const amount of Object.values(outpost.stored as Record<string, number>)) expect(amount).toBeLessThan(1);

      const { balances } = (await player.call("GET", "/wallet")).json();
      for (const [resource, amount] of Object.entries(collected as Record<string, number>)) {
        expect(balances[resource]).toBe(amount);
      }
      expect((await getLedger(db.pool, player.id))[0]).toMatchObject({
        reason: "outpost_collect",
        ref: `outpost:${id}`,
      });
      expect(await auditWallet(db.pool, player.id)).toEqual([]);

      // Collecting again right away gives nothing and is not an error.
      const again = await player.call("POST", `/outposts/${id}/collect`);
      expect(again.statusCode).toBe(200);
      expect(again.json().collected).toEqual({});
    }, 60_000);

    it("GET /outposts shows only my outposts and nothing about their owners", async () => {
      const me = await newPlayer("Я");
      const neighbour = await newPlayer("Сусід");
      expect((await me.call("POST", "/outposts", me.at)).statusCode).toBe(201);
      expect((await neighbour.call("POST", "/outposts", neighbour.at)).statusCode).toBe(201);

      const mine = await me.call("GET", "/outposts");
      expect(mine.statusCode).toBe(200);
      expect(mine.json().outposts.map((o: { cell: string }) => o.cell)).toEqual([cellOf(me.at)]);
      expect(await neighbour.outposts()).toHaveLength(1);

      const body = mine.body;
      for (const leak of [me.id, neighbour.id, "owner", "player", cellOf(neighbour.at)]) {
        expect(body).not.toContain(leak);
      }
      // The outpost stands in an allowed spot of the cell, not on the point where the player was.
      const [outpost] = mine.json().outposts;
      expect({ lat: outpost.lat, lng: outpost.lng }).not.toEqual(me.at);
    }, 60_000);

    describe("dev clock", () => {
      it("moves game time forward in dev mode, refuses bad offsets and never goes back", async () => {
        const player = await newPlayer("Лаборант");
        const start = await player.call("GET", "/dev/clock", undefined, devApp);
        expect(start.statusCode).toBe(200);
        expect(start.json().offsetHours).toBe(0);
        expect(Math.abs(Date.parse(start.json().now) - Date.now())).toBeLessThan(60_000);

        const forward = await player.call("POST", "/dev/clock", { offsetHours: 2.5 }, devApp);
        expect(forward.statusCode).toBe(200);
        expect(forward.json().offsetHours).toBe(2.5);
        expect(Date.parse(forward.json().now) - Date.now()).toBeGreaterThan(2.5 * HOUR - 60_000);
        expect(devClockOffsetMs()).toBe(2.5 * HOUR);

        for (const payload of [
          undefined,
          {},
          { offsetHours: -1 },
          { offsetHours: 24 * 60 + 1 },
          { offsetHours: "5" },
        ]) {
          const response = await player.call("POST", "/dev/clock", payload, devApp);
          expect({ payload, status: response.statusCode }).toEqual({ payload, status: 400 });
          expect(response.json()).toMatchObject({ error: "invalid_input" });
        }
        expect(devClockOffsetMs()).toBe(2.5 * HOUR);

        const back = await player.call("POST", "/dev/clock", { offsetHours: 0 }, devApp);
        expect(back.json().offsetHours).toBe(0);
        expect(devClockOffsetMs()).toBe(0);
      });

      it("is off without dev mode, even for a logged-in player, and the game time stays real", async () => {
        const player = await newPlayer("Хитрун");
        expect((await player.call("GET", "/dev/clock")).statusCode).toBe(404);
        expect((await player.call("POST", "/dev/clock", { offsetHours: 100 })).statusCode).toBe(404);
        expect(devClockOffsetMs()).toBe(0);
        const listed = await player.call("GET", "/outposts");
        expect(Math.abs(Date.parse(listed.json().now) - Date.now())).toBeLessThan(60_000);
      });
    });
  },
);
