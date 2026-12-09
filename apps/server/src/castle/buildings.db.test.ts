import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { grantCard, listCards } from "../cards/service";
import { loadConfig } from "../config";
import { changeWallet, getBalances, getLedger } from "../economy/wallet";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { hasOsm2pgsql, importOsm } from "../world/import";
import {
  BuildingError,
  cancelBuilding,
  collectCastleIncome,
  getCastleBuildings,
  recruitCard,
  startBuilding,
  tradeAtMarket,
} from "./buildings";
import { placeCastle } from "./service";

const fixture = fileURLToPath(new URL("../../test/fixtures/osm/liechtenstein-2013-08-03.osm.pbf", import.meta.url));
const osm2pgsqlAvailable = await hasOsm2pgsql();

// Far enough apart for the castle distance rule.
const spots = [
  { lat: 47.1705, lng: 9.514 },
  { lat: 47.1393, lng: 9.5228 },
  { lat: 47.2108, lng: 9.5205 },
  { lat: 47.1076, lng: 9.5276 },
  { lat: 47.2294, lng: 9.5462 },
  { lat: 47.1557, lng: 9.5104 },
  { lat: 47.0898, lng: 9.5054 },
  { lat: 47.1946, lng: 9.5321 },
  { lat: 47.1243, lng: 9.5179 },
  { lat: 47.2397, lng: 9.5584 },
  { lat: 47.0631, lng: 9.5222 },
  { lat: 47.2181, lng: 9.5413 },
  { lat: 47.0752, lng: 9.5671 },
  { lat: 47.1858, lng: 9.5028 },
  { lat: 47.2034, lng: 9.5602 },
];
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe.skipIf(!hasTestDatabase || !osm2pgsqlAvailable)(
  "castle buildings (needs TEST_DATABASE_URL and osm2pgsql)",
  () => {
    let db: TestDatabase;
    let next = 0;
    const T0 = Date.UTC(2026, 11, 1);

    /** A player with a castle of `faction` and enough resources to build. */
    const castleOwner = async (name: string, faction = "grove-wardens", rich = true) => {
      const at = spots[next++];
      if (!at) throw new Error("out of castle spots");
      const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [
        name,
      ]);
      const id = rows[0]?.id ?? "";
      await savePlayerCell(db.pool, id, at, "gps");
      await placeCastle(db.pool, id, at, faction, T0);
      if (rich) {
        await changeWallet(db.pool, id, { gold: 20_000, wood: 200, ore: 200, gems: 10 }, { reason: "dev_grant" });
      }
      return id;
    };
    const building = (view: Awaited<ReturnType<typeof getCastleBuildings>>, id: string) =>
      view.buildings.find((b) => b.id === id);
    const expectError = async (promise: Promise<unknown>, code: BuildingError["code"]) => {
      await expect(promise).rejects.toBeInstanceOf(BuildingError);
      await expect(promise).rejects.toMatchObject({ code });
    };

    beforeAll(async () => {
      db = await createTestDatabase();
      await importOsm(db.pool, db.url, fixture, true);
    }, 120_000);

    afterAll(async () => {
      await db?.drop();
    });

    it("starts a new castle with its starting buildings and its faction's buildings to build", async () => {
      const player = await castleOwner("Новий замок", "iron-guild");
      const view = await getCastleBuildings(db.pool, player, T0);
      expect(view.levels).toEqual({ "town-hall": 1 });
      expect(building(view, "town-hall")).toMatchObject({ level: 1, maxLevel: 3, problem: null });
      expect(building(view, "iron-workshop-1")).toMatchObject({ level: 0, problem: null });
      expect(building(view, "grove-dwelling-1")).toBeUndefined();
      await expectError(startBuilding(db.pool, player, "grove-dwelling-1", T0), "unknown_building");
    }, 60_000);

    it("pays, then finishes lazily when the time is up", async () => {
      const player = await castleOwner("Будівничий");
      const before = await getBalances(db.pool, player);
      const started = await startBuilding(db.pool, player, "storage", T0);
      expect(building(started, "storage")).toMatchObject({
        level: 0,
        construction: { level: 1, finishesAt: new Date(T0 + 30 * MINUTE).toISOString() },
      });
      const after = await getBalances(db.pool, player);
      expect(before.gold - after.gold).toBe(800);
      expect(before.wood - after.wood).toBe(10);

      expect(building(await getCastleBuildings(db.pool, player, T0 + 29 * MINUTE), "storage")?.level).toBe(0);
      // Nothing ran in between: reading after the finish time already shows the new level.
      const done = await getCastleBuildings(db.pool, player, T0 + 30 * MINUTE);
      expect(building(done, "storage")).toMatchObject({ level: 1, construction: null });
      // The next write folds it into the stored levels.
      await startBuilding(db.pool, player, "market", T0 + 31 * MINUTE);
      const { rows } = await db.pool.query(
        "SELECT building, level FROM castle_buildings b JOIN castles c ON c.id = b.castle_id WHERE c.owner_id = $1 ORDER BY building",
        [player],
      );
      expect(rows).toEqual([
        { building: "storage", level: 1 },
        { building: "town-hall", level: 1 },
      ]);
    }, 60_000);

    it("checks requirements and builds one thing at a time", async () => {
      const player = await castleOwner("Нетерплячий");
      await startBuilding(db.pool, player, "storage", T0);
      await expectError(startBuilding(db.pool, player, "market", T0 + MINUTE), "busy");
      const later = T0 + 30 * MINUTE;
      const error = await startBuilding(db.pool, player, "storage", later).catch((e: unknown) => e);
      expect(error).toMatchObject({ code: "requirements", details: { missing: { "town-hall": 2 } } });
    }, 60_000);

    it("charges once when asked twice", async () => {
      const player = await castleOwner("Двічі");
      await startBuilding(db.pool, player, "grove-dwelling-1", T0);
      await startBuilding(db.pool, player, "grove-dwelling-1", T0 + MINUTE);
      await Promise.all([1, 2, 3].map(() => startBuilding(db.pool, player, "grove-dwelling-1", T0 + 2 * MINUTE)));
      const charges = (await getLedger(db.pool, player)).filter(
        (e) => e.reason === "building" && e.resource === "gold",
      );
      expect(charges.map((e) => e.delta)).toEqual([-500]);
    }, 60_000);

    it("refuses without resources and changes nothing", async () => {
      const player = await castleOwner("Бідний", "grove-wardens", false);
      const error = await startBuilding(db.pool, player, "storage", T0).catch((e: unknown) => e);
      expect(error).toMatchObject({ code: "insufficient_resources", details: { missing: { gold: 800, wood: 10 } } });
      expect(building(await getCastleBuildings(db.pool, player, T0), "storage")?.construction).toBeNull();
    }, 60_000);

    it("gives back half when cancelled", async () => {
      const player = await castleOwner("Передумав");
      const before = await getBalances(db.pool, player);
      await startBuilding(db.pool, player, "market", T0);
      const { refund, castle } = await cancelBuilding(db.pool, player, "market", T0 + MINUTE);
      expect(refund).toEqual({ gold: 500, wood: 5 });
      expect(building(castle, "market")).toMatchObject({ level: 0, construction: null });
      const after = await getBalances(db.pool, player);
      expect(before.gold - after.gold).toBe(500);
      await expectError(cancelBuilding(db.pool, player, "market", T0 + MINUTE), "not_building");
    }, 60_000);

    it("brings in the town hall's gold lazily and pays it out once", async () => {
      const player = await castleOwner("Скарбник", "iron-guild", false);
      const half = await getCastleBuildings(db.pool, player, T0 + 12 * HOUR);
      expect(half.income).toMatchObject({ perDay: { gold: 500 }, caps: { gold: 2000 }, ready: { gold: 250 } });
      const all = await Promise.all(
        [1, 2, 3].map(() => collectCastleIncome(db.pool, player, T0 + 12 * HOUR).then((r) => r.collected.gold ?? 0)),
      );
      expect(all.reduce((a, b) => a + b, 0)).toBe(250);
      expect((await getBalances(db.pool, player)).gold).toBe(250);
      expect((await getLedger(db.pool, player)).filter((e) => e.reason === "castle_income")).toHaveLength(1);
      const again = await collectCastleIncome(db.pool, player, T0 + 12 * HOUR);
      expect(again.collected).toEqual({});
    }, 60_000);

    it("stops at the storage cap", async () => {
      const player = await castleOwner("Повна комора", "iron-guild", false);
      const month = await getCastleBuildings(db.pool, player, T0 + 30 * 24 * HOUR);
      expect(month.income.ready).toEqual({ gold: 2000 });
      expect(month.income.fullAt).toBe(new Date(T0 + 30 * 24 * HOUR).toISOString());
    }, 60_000);

    it("pays the new rate from the moment the town hall is finished", async () => {
      const player = await castleOwner("Мер");
      await startBuilding(db.pool, player, "town-hall", T0);
      // 2 h at 500 a day, then 10 h at 1000 a day.
      const view = await getCastleBuildings(db.pool, player, T0 + 12 * HOUR);
      expect(view.income.perDay).toEqual({ gold: 1000 });
      expect(view.income.stored.gold).toBeCloseTo((2 * 500 + 10 * 1000) / 24, 6);
      const { collected } = await collectCastleIncome(db.pool, player, T0 + 12 * HOUR);
      expect(collected).toEqual({ gold: 458 });
    }, 60_000);

    it("recruits permanent cards from the dwellings, as many as have grown", async () => {
      const player = await castleOwner("Вербувальник");
      await startBuilding(db.pool, player, "grove-dwelling-1", T0);
      const built = T0 + 30 * MINUTE;
      const offers = (await getCastleBuildings(db.pool, player, built)).recruits;
      expect(offers).toEqual([
        {
          creature: "moss-sentinel",
          name: expect.any(String),
          rarity: "common",
          available: 1,
          perWeek: 1,
          cap: 2,
          cost: { gold: 300 },
        },
        {
          creature: "willow-healer",
          name: expect.any(String),
          rarity: "rare",
          available: 1,
          perWeek: 1,
          cap: 2,
          cost: { gold: 900, crystal: 1 },
        },
      ]);
      const before = (await getBalances(db.pool, player)).gold;
      const cardsBefore = (await listCards(db.pool, player)).length;
      const results = await Promise.allSettled(
        [1, 2, 3].map(() => recruitCard(db.pool, player, "moss-sentinel", built)),
      );
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      expect(rejected.reason).toMatchObject({ code: "none_available" });
      const cards = await listCards(db.pool, player);
      expect(cards).toHaveLength(cardsBefore + 1);
      expect(cards.filter((c) => c.creatureId === "moss-sentinel" && c.kind === "permanent").length).toBeGreaterThan(0);
      expect(before - (await getBalances(db.pool, player)).gold).toBe(300);

      const weekLater = built + 7 * 24 * HOUR;
      const grown = (await getCastleBuildings(db.pool, player, weekLater)).recruits;
      expect(grown.find((o) => o.creature === "moss-sentinel")?.available).toBe(1);
      expect(grown.find((o) => o.creature === "willow-healer")?.available).toBe(2);
      await expectError(recruitCard(db.pool, player, "cog-gunner", weekLater), "not_recruitable");
    }, 60_000);

    it("recruits nothing without resources", async () => {
      const player = await castleOwner("Без грошей");
      await startBuilding(db.pool, player, "grove-dwelling-1", T0);
      const { gold = 0 } = await getBalances(db.pool, player);
      await changeWallet(db.pool, player, { gold: -gold }, { reason: "dev_grant" });
      const cardsBefore = (await listCards(db.pool, player)).length;
      await expectError(recruitCard(db.pool, player, "moss-sentinel", T0 + HOUR), "insufficient_resources");
      expect(await listCards(db.pool, player)).toHaveLength(cardsBefore);
      expect((await getCastleBuildings(db.pool, player, T0 + HOUR)).recruits[0]?.available).toBe(1);
    }, 60_000);

    it("exchanges resources at the market's rate, once per request id", async () => {
      const player = await castleOwner("Купець");
      await expectError(tradeAtMarket(db.pool, player, { give: "wood", amount: 10, take: "gold" }, T0), "no_market");
      await startBuilding(db.pool, player, "market", T0);
      const open = T0 + HOUR;
      expect((await getCastleBuildings(db.pool, player, open)).market.rate).toBe(0.5);
      const before = await getBalances(db.pool, player);
      const trade = { give: "wood", amount: 10, take: "gold", requestId: "trade-0001" } as const;
      const results = await Promise.all([1, 2].map(() => tradeAtMarket(db.pool, player, trade, open)));
      expect(results[0]?.got).toEqual({ gold: 250 });
      const after = await getBalances(db.pool, player);
      expect(before.wood - after.wood).toBe(10);
      expect(after.gold - before.gold).toBe(250);
      await expectError(tradeAtMarket(db.pool, player, { give: "gold", amount: 50, take: "wood" }, open), "too_little");
      await expectError(
        tradeAtMarket(db.pool, player, { give: "gems", amount: 1000, take: "gold" }, open),
        "insufficient_resources",
      );
    }, 60_000);

    it("builds cheaper and faster with a Builder hero", async () => {
      const player = await castleOwner("З будівничим");
      const card = await grantCard(db.pool, player, "moss-sentinel", "permanent");
      await db.pool.query(
        `INSERT INTO heroes (card_id, player_id, level, promoted_at, skills)
       VALUES ($1, $2, 3, now(), '{"thrift": 2, "haste": 1}')`,
        [card.id, player],
      );
      const before = await getBalances(db.pool, player);
      const view = await startBuilding(db.pool, player, "storage", T0);
      // 800 gold − 10%, 10 wood − 10%; 30 minutes − 8% = 27.6 → 28.
      expect(building(view, "storage")?.construction?.finishesAt).toBe(new Date(T0 + 28 * MINUTE).toISOString());
      const after = await getBalances(db.pool, player);
      expect(before.gold - after.gold).toBe(720);
      expect(before.wood - after.wood).toBe(9);
      expect(building(view, "market")?.next).toMatchObject({ cost: { gold: 900, wood: 9 }, minutes: 55 });
    }, 60_000);

    describe("over HTTP", () => {
      let app: FastifyInstance;
      beforeAll(async () => {
        app = buildApp({ config: { ...loadConfig(), devMode: true }, pool: db.pool });
        await app.ready();
      });
      afterAll(async () => {
        await app?.close();
      });

      it("needs a login and a castle", async () => {
        expect((await app.inject({ method: "GET", url: "/castle/buildings" })).statusCode).toBe(401);
        const login = await app.inject({ method: "POST", url: "/auth/dev-login" });
        const cookie = String(login.headers["set-cookie"]);
        const res = await app.inject({ method: "GET", url: "/castle/buildings", headers: { cookie } });
        expect(res.statusCode).toBe(404);
        expect(res.json()).toMatchObject({ error: "no_castle" });
        const bad = await app.inject({ method: "POST", url: "/castle/buildings/..%2F/build", headers: { cookie } });
        expect(bad.statusCode).toBe(404);
      });
    });
  },
);
