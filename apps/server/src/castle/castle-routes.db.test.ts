import { cellCenter, cellOf, parentCell } from "@atlas/shared";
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

  /** A logged-in player standing at a fresh spot (far from every other castle). */
  const newPlayer = async (name: string) => {
    const { rows } = await db.pool.query<{ id: string }>(
      "INSERT INTO players (name, level) VALUES ($1, 5) RETURNING id",
      [name],
    );
    const id = rows[0]?.id as string;
    await listCards(db.pool, id);
    lng += 0.05;
    const at = { lat: 50.45, lng };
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
        ["POST", "/castle", { lat: 50.45, lng: 30.1 }],
        ["POST", "/castle", { lat: 91, lng: 30.1, faction: "iron-guild" }],
        ["POST", "/castle", { lat: "north", lng: 30.1, faction: "iron-guild" }],
        ["POST", "/castle/relocate", { lat: 50.45 }],
        ["POST", "/castle/relocate", { lat: 50.45, lng: 181 }],
        ["GET", "/castles?lat=50.45", undefined],
        ["GET", "/castles?lat=50.45&lng=30.1&radius=5001", undefined],
        ["GET", "/castles?lat=50.45&lng=30.1&radius=-1", undefined],
        // Empty or non-number values used to be coerced to 0 (the point 0,0).
        ["POST", "/castle", { lat: null, lng: null, faction: "iron-guild" }],
        ["POST", "/castle", { lat: "", lng: "", faction: "iron-guild" }],
        ["POST", "/castle/relocate", { lat: true, lng: false }],
        ["POST", "/castle/relocate", { lat: [50.45], lng: [30.1] }],
        ["GET", "/castles?lat=&lng=", undefined],
        ["GET", "/castles?lat=50.45&lng=30.1&radius=", undefined],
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

    it("relocating too soon: 409 with the moment it becomes possible", async () => {
      const { at, call } = await castleOwner("Непосида", { ageDays: 1 });
      const { castle } = (await call("GET", "/castle")).json();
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
      expect(Object.keys(mine ?? {}).sort()).toEqual(["distance", "faction", "id", "lat", "lng", "mine", "ownerName"]);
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
