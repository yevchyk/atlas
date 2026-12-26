import { cellCenter, cellOf, distanceMeters, parentCell } from "@atlas/shared";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { listCards } from "../cards/service";
import { loadConfig } from "../config";
import { changeWallet, getBalances } from "../economy/wallet";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { startBuilding } from "./buildings";
import { loadCastleRules } from "./config";
import { placeCastle } from "./service";

/**
 * The castle routes over HTTP: what the client sees when it sends bad input, when the game says no,
 * and what /castles tells about other players' castles. The game rules behind them are tested in
 * castle.db.test.ts and buildings.db.test.ts; here only the layer the client talks to.
 */
const DAY = 86_400_000;
const MINUTE = 60_000;

describe.skipIf(!hasTestDatabase)("castle routes over HTTP (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let lng = 30.0;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  /** A logged-in player standing at a fresh spot (far from every other castle), or where they are told to. */
  const newPlayer = async (name: string, there?: { lat: number; lng: number }) => {
    const { rows } = await db.pool.query<{ id: string }>(
      "INSERT INTO players (name, level) VALUES ($1, 5) RETURNING id",
      [name],
    );
    const id = rows[0]?.id as string;
    await listCards(db.pool, id);
    lng += 0.05;
    const at = there ?? { lat: 50.45, lng };
    await savePlayerCell(db.pool, id, at, "gps");
    const token = await createSession(db.pool, id);
    const call = (method: "GET" | "POST" | "PUT", url: string, payload?: object): Promise<LightMyRequestResponse> =>
      app.inject({ method, url, payload, cookies: { [SESSION_COOKIE]: token } });
    return { id, at, call };
  };

  /** A player whose castle was placed `ageDays` ago, with buildings started back then (long finished now). */
  const castleOwner = async (name: string, { ageDays = 2, build = [] as string[], rich = true } = {}) => {
    const player = await newPlayer(name);
    const placedAt = Date.now() - ageDays * DAY;
    await placeCastle(db.pool, player.id, player.at, "grove-wardens", placedAt);
    if (rich) {
      await changeWallet(db.pool, player.id, { gold: 50_000, wood: 500, ore: 500, gems: 10 }, { reason: "dev_grant" });
    }
    let at = placedAt;
    for (const building of build) {
      await startBuilding(db.pool, player.id, building, at);
      at += 2 * 60 * MINUTE;
    }
    return player;
  };

  describe("bad input is a 400 and changes nothing", () => {
    it("on place, relocate and the castle list", async () => {
      const { call } = await newPlayer("Неуважний");
      const cases: [string, string, object | undefined][] = [
        ["POST", "/castle", { lat: 50.45, faction: "iron-guild" }],
        ["POST", "/castle", { lat: 91, lng: 30.1, faction: "iron-guild" }],
        ["POST", "/castle", { lat: "north", lng: 30.1, faction: "iron-guild" }],
        ["POST", "/castle/relocate", { lat: 50.45 }],
        ["POST", "/castle/relocate", { lat: 50.45, lng: 181 }],
        ["POST", "/castle", { lat: 50.45, lng: 30.1, site: { lat: 50.45 } }],
        ["GET", "/castle/sites?lat=50.45", undefined],
        ["GET", "/castles?lat=50.45", undefined],
        ["GET", "/castles?lat=50.45&lng=30.1&radius=5001", undefined],
        ["GET", "/castles?lat=50.45&lng=30.1&radius=-1", undefined],
      ];
      for (const [method, url, payload] of cases) {
        const response = await call(method as "GET" | "POST", url, payload);
        expect({ method, url, payload, status: response.statusCode }).toEqual({ method, url, payload, status: 400 });
        expect(response.json()).toMatchObject({ error: "invalid_input", message: expect.any(String) });
      }
      expect((await call("GET", "/castle")).json()).toMatchObject({ castle: null });
    });

    it("on recruit and market, without touching the wallet", async () => {
      const { id, call } = await castleOwner("Поспішний", { build: ["market"] });
      const before = await getBalances(db.pool, id);
      const cases: [string, object | undefined][] = [
        ["/castle/recruit", {}],
        ["/castle/recruit", { creature: "Moss Sentinel" }],
        ["/castle/recruit", { creature: "../moss-sentinel" }],
        ["/castle/market", { give: "wood", amount: 10, take: "wood" }],
        ["/castle/market", { give: "wood", amount: 0, take: "gold" }],
        ["/castle/market", { give: "wood", amount: -10, take: "gold" }],
        ["/castle/market", { give: "wood", amount: 2.5, take: "gold" }],
        ["/castle/market", { give: "wood", amount: "10", take: "gold" }],
        ["/castle/market", { give: "wood", amount: 2_000_000, take: "gold" }],
        ["/castle/market", { give: "mithril", amount: 10, take: "gold" }],
        ["/castle/market", { give: "wood", amount: 10, take: "gold", requestId: "short" }],
      ];
      for (const [url, payload] of cases) {
        const response = await call("POST", url, payload);
        expect({ url, payload, status: response.statusCode }).toEqual({ url, payload, status: 400 });
        expect(response.json()).toMatchObject({ error: "invalid_input" });
      }
      expect(await getBalances(db.pool, id)).toEqual(before);
    });

    it("an odd building id is an unknown building, not a server error", async () => {
      const { call } = await castleOwner("Цікавий");
      for (const id of ["Market", "market!", "..%2F..%2Fplayers", "a".repeat(65)]) {
        for (const action of ["build", "repair", "cancel"]) {
          const response = await call("POST", `/castle/buildings/${id}/${action}`);
          expect({ id, action, status: response.statusCode }).toEqual({ id, action, status: 404 });
        }
      }
    });
  });

  describe("places to choose from", () => {
    type Point = { lat: number; lng: number };
    const sitesOf = async (player: { at: Point; call: Awaited<ReturnType<typeof newPlayer>>["call"] }) => {
      const response = await player.call("GET", `/castle/sites?lat=${player.at.lat}&lng=${player.at.lng}`);
      expect(response.statusCode).toBe(200);
      return response.json().sites as Point[];
    };
    const { sites: rule, minDistanceMeters, publicResolution } = loadCastleRules();

    it("are a walk away from one another, the same however often one asks, and none is the player's own", async () => {
      const player = await newPlayer("Вибагливий");
      const sites = await sitesOf(player);
      expect(sites.length).toBeGreaterThan(1);
      expect(sites.length).toBeLessThanOrEqual(rule.offered);
      for (const [i, a] of sites.entries()) {
        expect(cellOf(a, publicResolution)).toBe(cellOf(player.at, publicResolution));
        for (const b of sites.slice(i + 1)) expect(distanceMeters(a, b)).toBeGreaterThanOrEqual(rule.apartMeters);
      }
      expect(await sitesOf(player)).toEqual(sites);

      // Somebody's door is not to be had by asking for it.
      const door = await player.call("POST", "/castle", { ...player.at, faction: "iron-guild", site: player.at });
      expect(door.statusCode).toBe(409);
      expect(door.json()).toMatchObject({ error: "site_gone" });

      const site = sites.at(-1) as Point;
      const placed = await player.call("POST", "/castle", { ...player.at, faction: "iron-guild", site });
      expect(placed.statusCode).toBe(201);
      expect(distanceMeters(placed.json().castle, site)).toBeLessThan(1);
    });

    it("are not offered where somebody else has settled meanwhile", async () => {
      const first = await newPlayer("Швидкий");
      const [site] = (await sitesOf(first)) as [Point];
      const second = await newPlayer("Повільний", first.at);
      const before = await sitesOf(second);
      await placeCastle(db.pool, first.id, first.at, "iron-guild", undefined, site);
      for (const p of await sitesOf(second)) expect(distanceMeters(p, site)).toBeGreaterThan(minDistanceMeters * 0.99);
      const taken = before.find((p) => distanceMeters(p, site) < minDistanceMeters * 0.99);
      if (!taken) return;
      const late = await second.call("POST", "/castle", { ...second.at, faction: "iron-guild", site: taken });
      expect(late.json()).toMatchObject({ error: "site_gone" });
    });

    it("to move to are others than the one the castle stands at", async () => {
      const player = await castleOwner("Мандрівник", { ageDays: 1 });
      const { castle } = (await player.call("GET", "/castle")).json();
      const sites = await sitesOf(player);
      for (const p of sites) expect(distanceMeters(p, castle)).toBeGreaterThanOrEqual(rule.apartMeters);
      const moved = await player.call("POST", "/castle/relocate", { ...player.at, site: sites[0] });
      expect(moved.statusCode).toBe(200);
      expect(distanceMeters(moved.json().castle, sites[0] as Point)).toBeLessThan(1);
    });
  });

  describe("the game's refusals reach the client with their code and details", () => {
    it("no castle yet: 404 no_castle everywhere a castle is needed", async () => {
      const { call } = await newPlayer("Без замку");
      const requests: [string, string, object?][] = [
        ["POST", "/castle/relocate", { lat: 50.45, lng: 30.1 }],
        ["GET", "/castle/buildings"],
        ["POST", "/castle/collect"],
        ["POST", "/castle/recruit", { creature: "moss-sentinel" }],
        ["POST", "/castle/market", { give: "wood", amount: 10, take: "gold" }],
        ["GET", "/castle/garrison"],
        ["PUT", "/castle/garrison", { slots: [] }],
      ];
      for (const [method, url, payload] of requests) {
        const response = await call(method as "GET" | "POST" | "PUT", url, payload);
        expect({ url, status: response.statusCode }).toEqual({ url, status: 404 });
        expect(response.json()).toMatchObject({ error: "no_castle", message: expect.any(String) });
      }
    });

    it("placing: 201 with the castle, then 409 castle_exists, 400 unknown_faction, 403 too_far", async () => {
      const { at, call } = await newPlayer("Засновник");
      const unknown = await call("POST", "/castle", { ...at, faction: "no-such-faction" });
      expect(unknown.statusCode).toBe(400);
      expect(unknown.json()).toMatchObject({ error: "unknown_faction" });

      const far = await call("POST", "/castle", { lat: at.lat + 0.1, lng: at.lng, faction: "iron-guild" });
      expect(far.statusCode).toBe(403);
      expect(far.json()).toMatchObject({ error: "too_far" });

      const placed = await call("POST", "/castle", { ...at, faction: "iron-guild" });
      expect(placed.statusCode).toBe(201);
      expect(placed.json().castle).toMatchObject({ faction: "iron-guild" });
      expect((await call("GET", "/castle")).json().castle).toEqual(placed.json().castle);

      const again = await call("POST", "/castle", { ...at, faction: "iron-guild" });
      expect(again.statusCode).toBe(409);
      expect(again.json()).toMatchObject({ error: "castle_exists" });
    });

    it("relocating: the first move is free, the next one is a 409 with the moment it becomes possible", async () => {
      const { at, call } = await castleOwner("Непосида", { ageDays: 1 });
      const first = await call("POST", "/castle/relocate", at);
      expect(first.statusCode).toBe(200);
      const { castle } = (await call("GET", "/castle")).json();
      expect(castle).toEqual(first.json().castle);
      expect(Date.parse(castle.relocateAfter)).toBeGreaterThan(Date.now());
      expect((await call("GET", `/castle/sites?lat=${at.lat}&lng=${at.lng}`)).json()).toMatchObject({
        error: "relocate_cooldown",
      });
      const response = await call("POST", "/castle/relocate", at);
      expect(response.statusCode).toBe(409);
      expect(response.json()).toEqual({
        error: "relocate_cooldown",
        message: expect.any(String),
        after: castle.relocateAfter,
      });
    });

    it("market: 409 no_market before it is built; 409 with what is missing when the wallet is short", async () => {
      const without = await castleOwner("Без ринку");
      const noMarket = await without.call("POST", "/castle/market", { give: "wood", amount: 10, take: "gold" });
      expect(noMarket.statusCode).toBe(409);
      expect(noMarket.json()).toMatchObject({ error: "no_market" });

      const { call } = await castleOwner("Бідний", { build: ["market"] });
      const short = await call("POST", "/castle/market", { give: "gems", amount: 1000, take: "gold" });
      expect(short.statusCode).toBe(409);
      expect(short.json()).toMatchObject({ error: "insufficient_resources", missing: { gems: 990 } });

      const tiny = await call("POST", "/castle/market", { give: "gold", amount: 1, take: "wood" });
      expect(tiny.statusCode).toBe(409);
      expect(tiny.json()).toMatchObject({ error: "too_little" });
    });

    it("market: the same request id sent twice exchanges once", async () => {
      const { id, call } = await castleOwner("Обережний", { build: ["market"] });
      const before = await getBalances(db.pool, id);
      const trade = { give: "wood", amount: 10, take: "gold", requestId: "http-trade-0001" };
      const first = await call("POST", "/castle/market", trade);
      const second = await call("POST", "/castle/market", trade);
      expect(first.statusCode).toBe(200);
      expect(second.statusCode).toBe(200);
      expect(first.json()).toMatchObject({ gave: { wood: 10 }, got: { gold: expect.any(Number) } });
      const got = first.json().got.gold as number;
      expect(got).toBeGreaterThan(0);
      const after = await getBalances(db.pool, id);
      expect(after.wood).toBe((before.wood ?? 0) - 10);
      expect(after.gold).toBe((before.gold ?? 0) + got);
    });

    it("recruit: 201 with the card; 409 for a creature no dwelling offers", async () => {
      const { call } = await castleOwner("Наймач", { build: ["grove-dwelling-1"] });
      const recruited = await call("POST", "/castle/recruit", { creature: "moss-sentinel" });
      expect(recruited.statusCode).toBe(201);
      expect(recruited.json().card).toMatchObject({ creatureId: "moss-sentinel" });

      const other = await call("POST", "/castle/recruit", { creature: "cog-gunner" });
      expect(other.statusCode).toBe(409);
      expect(other.json()).toMatchObject({ error: "not_recruitable" });
    });

    it("collect: 200 with whole units in the wallet", async () => {
      const { id, call } = await castleOwner("Скарбник", { rich: false });
      const response = await call("POST", "/castle/collect");
      expect(response.statusCode).toBe(200);
      const { collected } = response.json() as { collected: Record<string, number> };
      expect(collected.gold).toBeGreaterThan(0);
      expect(Number.isInteger(collected.gold)).toBe(true);
      expect((await getBalances(db.pool, id)).gold).toBe(collected.gold);
    });
  });

  describe("GET /castles shows other castles without giving away where their owners live", () => {
    it("lists castles at their public points, with no owner id or cell", async () => {
      const me = await castleOwner("Я");
      const { rows } = await db.pool.query<{ owner_id: string; cell: string; lat: number; lng: number }>(
        "SELECT owner_id, cell, ST_Y(public_location) AS lat, ST_X(public_location) AS lng FROM castles WHERE owner_id = $1",
        [me.id],
      );
      const stored = rows[0] as { owner_id: string; cell: string; lat: number; lng: number };

      const response = await me.call("GET", `/castles?lat=${me.at.lat}&lng=${me.at.lng}&radius=1500`);
      expect(response.statusCode).toBe(200);
      const { castles } = response.json() as { castles: Record<string, unknown>[] };
      const mine = castles.find((c) => c.mine === true);
      expect(mine).toBeDefined();
      expect(Object.keys(mine ?? {}).sort()).toEqual([
        "distance",
        "faction",
        "id",
        "lat",
        "lng",
        "mine",
        "name",
        "ownerName",
        "yard",
      ]);
      // The first yard, 80 metres wide, lies around the public point and tells nothing more.
      const corners = mine?.yard as Array<[number, number]>;
      for (const [lng, lat] of corners) {
        expect(distanceMeters({ lat, lng }, stored)).toBeCloseTo(Math.hypot(40, 40), 0);
      }
      expect(mine?.ownerName).toBe("Я");

      // The point shown is not where the owner stood, nor the centre of the cell they stood in.
      const shown = { lat: mine?.lat as number, lng: mine?.lng as number };
      expect(shown).not.toEqual(me.at);
      expect(shown).not.toEqual(cellCenter(stored.cell));
      // It is the stored public point, somewhere in the coarser cell (possibly the owner's own fine cell, by chance).
      expect(shown).toEqual({ lat: stored.lat, lng: stored.lng });
      const coarse = loadCastleRules().publicResolution;
      // The point is drawn inside the coarse cell's polygon. H3 children do not nest exactly inside their parent,
      // so look the point up at the coarse resolution directly instead of via its fine cell's parent.
      expect(cellOf(shown, coarse)).toBe(parentCell(stored.cell, coarse));

      const body = response.body;
      expect(body).not.toContain(me.id);
      expect(body).not.toContain(stored.cell);
    });

    it("marks only my own castle as mine and respects the radius", async () => {
      const neighbour = await castleOwner("Сусід");
      const visitor = await newPlayer("Гість");
      await savePlayerCell(db.pool, visitor.id, neighbour.at, "gps");

      const near = (
        await visitor.call("GET", `/castles?lat=${neighbour.at.lat}&lng=${neighbour.at.lng}&radius=1500`)
      ).json().castles as { ownerName: string; mine: boolean; distance: number }[];
      const theirs = near.find((c) => c.ownerName === "Сусід");
      expect(theirs).toMatchObject({ mine: false });
      expect(near.every((c) => c.distance <= 1500)).toBe(true);
      expect(near.some((c) => c.mine)).toBe(false);

      // About 55 km north: nothing there.
      const far = (await visitor.call("GET", `/castles?lat=${neighbour.at.lat + 0.5}&lng=${neighbour.at.lng}`)).json();
      expect(far.castles.find((c: { ownerName: string }) => c.ownerName === "Сусід")).toBeUndefined();
    });
  });
});
