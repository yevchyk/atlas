import {
  type CastleBuildingsView,
  cellOf,
  marketQuote,
  marketRate,
  offsetMeters,
  parentCell,
  type WalletChanges,
} from "@atlas/shared";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { listCards } from "../cards/service";
import { loadConfig } from "../config";
import { loadContent } from "../content";
import { changeWallet, getBalances } from "../economy/wallet";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { startBuilding } from "./buildings";
import { loadCastleRules } from "./config";
import { placeCastle } from "./service";

/**
 * Relocating, recruiting and trading at the market over HTTP: status codes, bodies and exactly what
 * moves in the wallet, the cards and the castle row. castle-routes.db.test.ts covers bad input and
 * the first refusals; castle.db.test.ts and buildings.db.test.ts the rules called directly.
 */
const DAY = 86_400_000;
const HOUR = 3_600_000;

type Point = { lat: number; lng: number };

/** Balances before minus balances after, only the resources that moved (positive = spent). */
const spent = (before: Record<string, number>, after: Record<string, number>): WalletChanges => {
  const diff: Record<string, number> = {};
  for (const resource of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const delta = (before[resource] ?? 0) - (after[resource] ?? 0);
    if (delta !== 0) diff[resource] = delta;
  }
  return diff;
};

/** The recruit price of a creature, from its rarity in content and the castle rules. */
const recruitPrice = (creature: string): WalletChanges => {
  const rarity = loadContent().creatureById.get(creature)?.rarity ?? "common";
  return { ...(loadCastleRules().recruit.cost[rarity] ?? {}) };
};

/** The market's rate with only the market standing, at `level`. */
const marketRateAt = (level: number) => marketRate(loadContent().buildings, { market: level });

/** A test database and app, with logged-in castle owners standing at fresh spots far apart. */
function useCastleWorld(startLng: number) {
  const world = {} as { db: TestDatabase; app: FastifyInstance };
  let lng = startLng;

  beforeAll(async () => {
    world.db = await createTestDatabase();
    world.app = buildApp({ config: loadConfig({}), pool: world.db.pool });
    await world.app.ready();
  });

  afterAll(async () => {
    await world.app?.close();
    await world.db?.drop();
  });

  /** A logged-in player standing at a fresh spot (far from every other castle). */
  const newPlayer = async (name: string) => {
    const { db, app } = world;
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
    const call = (method: "GET" | "POST", url: string, payload?: object): Promise<LightMyRequestResponse> =>
      app.inject({ method, url, payload, cookies: { [SESSION_COOKIE]: token } });
    return { id, at, call };
  };

  /**
   * A player whose castle was placed `ageDays` ago, with `build` started back then two hours apart
   * (long finished now). `rich` tops the wallet up well beyond any cost here.
   */
  const castleOwner = async (name: string, { ageDays = 2, build = [] as string[], rich = true } = {}) => {
    const { db } = world;
    const player = await newPlayer(name);
    const placedAt = Date.now() - ageDays * DAY;
    await placeCastle(db.pool, player.id, player.at, "grove-wardens", placedAt);
    if (rich) {
      await changeWallet(
        db.pool,
        player.id,
        { gold: 50_000, wood: 500, ore: 500, gems: 10, crystal: 10, mercury: 10 },
        { reason: "dev_grant" },
      );
    }
    let when = placedAt;
    for (const building of build) {
      await startBuilding(db.pool, player.id, building, when);
      when += 2 * HOUR;
    }
    /** The castle row as stored: where it really is and where it is shown. */
    const stored = async () =>
      (
        await db.pool.query<{ id: string; faction: string; cell: string; lat: number; lng: number; placed_at: Date }>(
          `SELECT id, faction, cell, ST_Y(public_location) AS lat, ST_X(public_location) AS lng, placed_at
           FROM castles WHERE owner_id = $1`,
          [player.id],
        )
      ).rows[0];
    const cards = async () => (await listCards(db.pool, player.id)).map((card) => card.id).sort();
    const view = async () => (await player.call("GET", "/castle/buildings")).json() as CastleBuildingsView;
    const wallet = () => getBalances(db.pool, player.id);
    return { ...player, placedAt, stored, cards, view, wallet };
  };

  return { world, newPlayer, castleOwner };
}

describe.skipIf(!hasTestDatabase)(
  "castle relocate, recruit and market routes over HTTP (needs TEST_DATABASE_URL)",
  () => {
    const { world, newPlayer, castleOwner } = useCastleWorld(32.0);
    const rules = loadCastleRules();

    it("each of the three needs a login and changes nothing without one", async () => {
      const owner = await castleOwner("Анонім", {
        ageDays: rules.relocateCooldownDays + 1,
        build: ["market", "grove-dwelling-1"],
      });
      const castle = await owner.stored();
      const wallet = await owner.wallet();
      const cards = await owner.cards();
      const requests: [string, object][] = [
        ["/castle/relocate", owner.at],
        ["/castle/recruit", { creature: "moss-sentinel" }],
        ["/castle/market", { give: "wood", amount: 10, take: "gold" }],
      ];
      for (const [url, payload] of requests) {
        const response = await world.app.inject({ method: "POST", url, payload });
        expect({ url, status: response.statusCode }).toEqual({ url, status: 401 });
        expect(response.json()).toMatchObject({ error: "unauthorized" });
      }
      expect(await owner.stored()).toEqual(castle);
      expect(await owner.wallet()).toEqual(wallet);
      expect(await owner.cards()).toEqual(cards);
    });

    describe("POST /castle/relocate", () => {
      it("200 after the cooldown: the same castle, in the cell the owner stands in now, with a new cooldown", async () => {
        const owner = await castleOwner("Кочівник", { ageDays: rules.relocateCooldownDays + 1 });
        const before = await owner.stored();
        const wallet = await owner.wallet();
        // About 1.4 km east: well clear of the old spot and of every other castle here.
        const there = offsetMeters(owner.at, 1400, 90);
        await savePlayerCell(world.db.pool, owner.id, there, "gps");

        const startedAt = Date.now();
        const response = await owner.call("POST", "/castle/relocate", there);
        const endedAt = Date.now();
        expect(response.statusCode).toBe(200);
        const { castle } = response.json();
        expect(castle).toMatchObject({ id: before?.id, faction: "grove-wardens" });
        const placedAt = Date.parse(castle.placedAt);
        expect(placedAt).toBeGreaterThanOrEqual(startedAt);
        expect(placedAt).toBeLessThanOrEqual(endedAt);
        expect(Date.parse(castle.relocateAfter)).toBe(placedAt + rules.relocateCooldownDays * DAY);

        const after = await owner.stored();
        expect(after?.cell).toBe(cellOf(there));
        expect(after?.cell).not.toBe(before?.cell);
        // Shown at the stored public point, somewhere in the coarse cell around the new spot.
        expect({ lat: castle.lat, lng: castle.lng }).toEqual({ lat: after?.lat, lng: after?.lng });
        expect(cellOf(castle, rules.publicResolution)).toBe(parentCell(cellOf(there), rules.publicResolution));
        expect((await owner.call("GET", "/castle")).json().castle).toEqual(castle);
        // Moving is free.
        expect(await owner.wallet()).toEqual(wallet);

        // And the cooldown starts again.
        const again = await owner.call("POST", "/castle/relocate", there);
        expect(again.statusCode).toBe(409);
        expect(again.json()).toEqual({
          error: "relocate_cooldown",
          message: expect.any(String),
          after: castle.relocateAfter,
        });
        expect(await owner.stored()).toEqual(after);
      });

      it("409 relocate_cooldown before it is time; the castle stays where it was", async () => {
        const owner = await castleOwner("Непосида", { ageDays: rules.relocateCooldownDays - 1 });
        const before = await owner.stored();
        const there = offsetMeters(owner.at, 1400, 90);
        await savePlayerCell(world.db.pool, owner.id, there, "gps");

        const response = await owner.call("POST", "/castle/relocate", there);
        expect(response.statusCode).toBe(409);
        expect(response.json()).toEqual({
          error: "relocate_cooldown",
          message: expect.any(String),
          after: new Date((before?.placed_at.getTime() ?? 0) + rules.relocateCooldownDays * DAY).toISOString(),
        });
        expect(await owner.stored()).toEqual(before);
      });

      it("403 too_far when asked to move somewhere other than where the owner stands", async () => {
        const owner = await castleOwner("Мрійник", { ageDays: rules.relocateCooldownDays + 1 });
        const before = await owner.stored();
        const response = await owner.call("POST", "/castle/relocate", offsetMeters(owner.at, 1400, 90));
        expect(response.statusCode).toBe(403);
        expect(response.json()).toMatchObject({ error: "too_far" });
        expect(await owner.stored()).toEqual(before);
      });

      it("409 location_required when the owner's last position is too old", async () => {
        const owner = await castleOwner("Мовчун", { ageDays: rules.relocateCooldownDays + 1 });
        const before = await owner.stored();
        await world.db.pool.query(
          "UPDATE player_location SET updated_at = now() - make_interval(mins => $2) WHERE player_id = $1",
          [owner.id, rules.presence.maxLocationAgeMinutes + 1],
        );
        const response = await owner.call("POST", "/castle/relocate", owner.at);
        expect(response.statusCode).toBe(409);
        expect(response.json()).toMatchObject({ error: "location_required" });
        expect(await owner.stored()).toEqual(before);
      });

      it("409 too_close next to another player's castle; both castles stay put", async () => {
        const neighbour = await castleOwner("Сусід");
        const theirs = await neighbour.stored();
        const owner = await castleOwner("Прибулець", { ageDays: rules.relocateCooldownDays + 1 });
        const before = await owner.stored();
        await savePlayerCell(world.db.pool, owner.id, neighbour.at, "gps");

        const response = await owner.call("POST", "/castle/relocate", neighbour.at);
        expect(response.statusCode).toBe(409);
        expect(response.json()).toMatchObject({ error: "too_close" });
        expect(await owner.stored()).toEqual(before);
        expect(await neighbour.stored()).toEqual(theirs);
      });

      it("404 no_castle for a player without one", async () => {
        const { at, call } = await newPlayer("Безхатько");
        const response = await call("POST", "/castle/relocate", at);
        expect(response.statusCode).toBe(404);
        expect(response.json()).toMatchObject({ error: "no_castle" });
        expect((await call("GET", "/castle")).json()).toMatchObject({ castle: null });
      });
    });

    describe("POST /castle/recruit", () => {
      it("201 with the new permanent card; the price of its rarity is charged once and one card is used up", async () => {
        const owner = await castleOwner("Наймач", { build: ["grove-dwelling-1"] });
        for (const creature of ["moss-sentinel", "willow-healer"]) {
          const offer = (await owner.view()).recruits.find((r) => r.creature === creature);
          expect(offer?.available).toBeGreaterThanOrEqual(1);
          expect(offer?.cost).toEqual(recruitPrice(creature));
          const wallet = await owner.wallet();
          const cards = await owner.cards();

          const response = await owner.call("POST", "/castle/recruit", { creature });
          expect(response.statusCode).toBe(201);
          const { card, castle } = response.json();
          expect(card).toMatchObject({ creatureId: creature, kind: "permanent" });
          expect(await owner.cards()).toEqual([...cards, card.id].sort());
          expect(spent(wallet, await owner.wallet())).toEqual(recruitPrice(creature));
          const left = (castle as CastleBuildingsView).recruits.find((r) => r.creature === creature);
          expect(left?.available).toBe((offer?.available ?? 0) - 1);
        }
        // The rare one costs more than gold: the price is read from its rarity, not a flat one.
        expect(Object.keys(recruitPrice("willow-healer"))).toContain("crystal");
      });

      it("409 none_available once this week's cards are taken, and nothing is charged", async () => {
        const owner = await castleOwner("Ненаситний", { build: ["grove-dwelling-1"] });
        const available = (await owner.view()).recruits.find((r) => r.creature === "moss-sentinel")?.available ?? 0;
        for (let i = 0; i < available; i++) {
          expect((await owner.call("POST", "/castle/recruit", { creature: "moss-sentinel" })).statusCode).toBe(201);
        }
        const wallet = await owner.wallet();
        const cards = await owner.cards();

        const response = await owner.call("POST", "/castle/recruit", { creature: "moss-sentinel" });
        expect(response.statusCode).toBe(409);
        expect(response.json()).toMatchObject({ error: "none_available" });
        expect(await owner.wallet()).toEqual(wallet);
        expect(await owner.cards()).toEqual(cards);
      });

      it("409 not_recruitable without the dwelling, for another faction's creature or an unknown one", async () => {
        const without = await castleOwner("Без житла");
        const withDwelling = await castleOwner("Чужинець", { build: ["grove-dwelling-1"] });
        const cases: [typeof without, string][] = [
          [without, "moss-sentinel"],
          [withDwelling, "cog-gunner"],
          [withDwelling, "no-such-creature"],
        ];
        for (const [owner, creature] of cases) {
          const wallet = await owner.wallet();
          const cards = await owner.cards();
          const response = await owner.call("POST", "/castle/recruit", { creature });
          expect({ creature, status: response.statusCode }).toEqual({ creature, status: 409 });
          expect(response.json()).toMatchObject({ error: "not_recruitable", message: expect.any(String) });
          expect(await owner.wallet()).toEqual(wallet);
          expect(await owner.cards()).toEqual(cards);
        }
      });

      it("409 insufficient_resources with exactly the shortage; no card is made and none is used up", async () => {
        const owner = await castleOwner("Бідний наймач", { build: ["grove-dwelling-1"] });
        const price = recruitPrice("willow-healer");
        // Leave one unit short of every resource the price asks for, and nothing else.
        const balances = await owner.wallet();
        const target = Object.fromEntries(
          Object.entries(price).map(([resource, amount]) => [resource, (amount ?? 0) - 1]),
        );
        const changes = Object.fromEntries(
          Object.entries(balances)
            .map(([resource, amount]) => [resource, (target[resource] ?? 0) - amount] as const)
            .filter(([, delta]) => delta !== 0),
        );
        await changeWallet(world.db.pool, owner.id, changes, { reason: "dev_grant" });
        const wallet = await owner.wallet();
        const cards = await owner.cards();
        const offer = (await owner.view()).recruits.find((r) => r.creature === "willow-healer");

        const response = await owner.call("POST", "/castle/recruit", { creature: "willow-healer" });
        expect(response.statusCode).toBe(409);
        expect(response.json()).toEqual({
          error: "insufficient_resources",
          message: expect.any(String),
          missing: Object.fromEntries(Object.keys(price).map((resource) => [resource, 1])),
        });
        expect(await owner.wallet()).toEqual(wallet);
        expect(await owner.cards()).toEqual(cards);
        expect((await owner.view()).recruits.find((r) => r.creature === "willow-healer")?.available).toBe(
          offer?.available,
        );
      });
    });

    describe("POST /castle/market", () => {
      it("409 no_market without a market, and nothing moves", async () => {
        const owner = await castleOwner("Без ринку");
        expect((await owner.view()).market.rate).toBe(0);
        const wallet = await owner.wallet();
        const response = await owner.call("POST", "/castle/market", { give: "wood", amount: 10, take: "gold" });
        expect(response.statusCode).toBe(409);
        expect(response.json()).toMatchObject({ error: "no_market", message: expect.any(String) });
        expect(await owner.wallet()).toEqual(wallet);
      });

      it("200: pays what marketQuote says, rounded down, and the wallet moves by exactly that", async () => {
        const owner = await castleOwner("Купець", { build: ["market"] });
        const { values } = rules.market;
        const rate = marketRateAt(1);
        expect((await owner.view()).market).toEqual({ rate, values });
        const trades = [
          { give: "wood", amount: 10, take: "gold" },
          { give: "gold", amount: 150, take: "wood" },
          { give: "wood", amount: 7, take: "ore" },
        ] as const;
        // At least one of these trades is worth a fraction of a unit, so rounding matters.
        expect(
          trades.some((t) => !Number.isInteger((t.amount * (values[t.give] ?? 0) * rate) / (values[t.take] ?? 1))),
        ).toBe(true);
        for (const trade of trades) {
          const quote = marketQuote(values, rate, trade.give, trade.amount, trade.take);
          const exact = (trade.amount * (values[trade.give] ?? 0) * rate) / (values[trade.take] ?? 1);
          expect(quote).toBe(Math.floor(exact + 1e-9));
          expect(quote).toBeGreaterThan(0);
          const wallet = await owner.wallet();

          const response = await owner.call("POST", "/castle/market", trade);
          expect(response.statusCode).toBe(200);
          expect(response.json()).toMatchObject({
            gave: { [trade.give]: trade.amount },
            got: { [trade.take]: quote },
            castle: { market: { rate } },
          });
          expect(spent(wallet, await owner.wallet())).toEqual({ [trade.give]: trade.amount, [trade.take]: -quote });
        }
      });

      it("409 too_little when the trade is worth less than one unit, and nothing moves", async () => {
        const owner = await castleOwner("Скупий", { build: ["market"] });
        const rate = marketRateAt(1);
        expect(marketQuote(rules.market.values, rate, "gold", 1, "gems")).toBe(0);
        const wallet = await owner.wallet();
        const response = await owner.call("POST", "/castle/market", { give: "gold", amount: 1, take: "gems" });
        expect(response.statusCode).toBe(409);
        expect(response.json()).toMatchObject({ error: "too_little" });
        expect(await owner.wallet()).toEqual(wallet);
      });

      it("409 insufficient_resources with exactly the shortage, and nothing moves", async () => {
        const owner = await castleOwner("Марнотрат", { build: ["market"] });
        const wallet = await owner.wallet();
        const amount = (wallet.crystal ?? 0) + 3;
        const response = await owner.call("POST", "/castle/market", { give: "crystal", amount, take: "gold" });
        expect(response.statusCode).toBe(409);
        expect(response.json()).toEqual({
          error: "insufficient_resources",
          message: expect.any(String),
          missing: { crystal: 3 },
        });
        expect(await owner.wallet()).toEqual(wallet);
      });

      it("a request id exchanges once per castle; different ids or none exchange every time", async () => {
        const owner = await castleOwner("Обачний", { build: ["market"] });
        const other = await castleOwner("Інший", { build: ["market"] });
        const quote = marketQuote(rules.market.values, marketRateAt(1), "wood", 10, "gold");
        const once = { wood: 10, gold: -quote };
        const twice = { wood: 20, gold: -2 * quote };

        const cases: [string, object[], WalletChanges][] = [
          ["same id twice", [{ requestId: "trade-same-0001" }, { requestId: "trade-same-0001" }], once],
          ["different ids", [{ requestId: "trade-diff-0001" }, { requestId: "trade-diff-0002" }], twice],
          ["no id", [{}, {}], twice],
        ];
        for (const [name, extras, expected] of cases) {
          const wallet = await owner.wallet();
          for (const extra of extras) {
            const response = await owner.call("POST", "/castle/market", {
              give: "wood",
              amount: 10,
              take: "gold",
              ...extra,
            });
            expect({ name, status: response.statusCode }).toEqual({ name, status: 200 });
            expect(response.json()).toMatchObject({ gave: { wood: 10 }, got: { gold: quote } });
          }
          expect({ name, spent: spent(wallet, await owner.wallet()) }).toEqual({ name, spent: expected });
        }

        // Another player's castle may use the same id: it is their own trade.
        const theirs = await other.wallet();
        const response = await other.call("POST", "/castle/market", {
          give: "wood",
          amount: 10,
          take: "gold",
          requestId: "trade-same-0001",
        });
        expect(response.statusCode).toBe(200);
        expect(spent(theirs, await other.wallet())).toEqual(once);
      });

      it("400 invalid_input for a malformed trade, and nothing moves", async () => {
        const owner = await castleOwner("Плутаний", { build: ["market"] });
        const wallet = await owner.wallet();
        const cases: (object | undefined)[] = [
          undefined,
          { give: "wood", amount: 10 },
          { give: "wood", amount: 10, take: "mithril" },
          { give: "wood", amount: 10, take: "gold", requestId: "x".repeat(65) },
          { give: "wood", amount: 10, take: "gold", requestId: 12345678 },
        ];
        for (const payload of cases) {
          const response = await owner.call("POST", "/castle/market", payload);
          expect({ payload, status: response.statusCode }).toEqual({ payload, status: 400 });
          expect(response.json()).toMatchObject({ error: "invalid_input" });
        }
        expect(await owner.wallet()).toEqual(wallet);
      });
    });
  },
);

/**
 * Forbidden zones need OSM tables. Instead of importing an extract, this world gets the three tables
 * the import makes (same columns as apps/server/osm/atlas.lua) with one synthetic military area.
 */
describe.skipIf(!hasTestDatabase)("castle relocate into a forbidden zone over HTTP (needs TEST_DATABASE_URL)", () => {
  const { world, castleOwner } = useCastleWorld(34.0);
  const rules = loadCastleRules();
  let base: Point;

  beforeAll(async () => {
    const { pool } = world.db;
    await pool.query(`
      CREATE TABLE osm_areas (osm_id bigint, tags jsonb NOT NULL, geom geometry(MultiPolygon, 4326) NOT NULL);
      CREATE TABLE osm_lines (osm_id bigint, tags jsonb NOT NULL, geom geometry(LineString, 4326) NOT NULL);
      CREATE TABLE osm_points (osm_id bigint, tags jsonb NOT NULL, geom geometry(Point, 4326) NOT NULL);
    `);
    // A 300 m military square about 1.4 km east of the first owner's spot.
    base = offsetMeters({ lat: 50.45, lng: 34.05 }, 1400, 90);
    const sw = offsetMeters(offsetMeters(base, 150, 180), 150, 270);
    const ne = offsetMeters(offsetMeters(base, 150, 0), 150, 90);
    await pool.query(
      `INSERT INTO osm_areas (osm_id, tags, geom)
       VALUES (-900000001, '{"landuse": "military", "synthetic": "test"}', ST_GeomFromText($1, 4326))`,
      [
        `MULTIPOLYGON(((${sw.lng} ${sw.lat}, ${ne.lng} ${sw.lat}, ${ne.lng} ${ne.lat}, ${sw.lng} ${ne.lat}, ${sw.lng} ${sw.lat})))`,
      ],
    );
  });

  it("409 forbidden_zone with the zone ids; the castle stays where it was", async () => {
    const owner = await castleOwner("Розвідник", { ageDays: rules.relocateCooldownDays + 1 });
    expect(owner.at).toEqual({ lat: 50.45, lng: 34.05 });
    const before = await owner.stored();
    await savePlayerCell(world.db.pool, owner.id, base, "gps");

    const response = await owner.call("POST", "/castle/relocate", base);
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "forbidden_zone", message: expect.any(String), zones: ["military"] });
    expect(await owner.stored()).toEqual(before);

    // Just outside the zone and its buffer the same owner may move.
    const outside = offsetMeters(base, 600, 0);
    await savePlayerCell(world.db.pool, owner.id, outside, "gps");
    const moved = await owner.call("POST", "/castle/relocate", outside);
    expect(moved.statusCode).toBe(200);
    expect((await owner.stored())?.cell).toBe(cellOf(outside));
  });
});
