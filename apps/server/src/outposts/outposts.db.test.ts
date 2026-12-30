import { fileURLToPath } from "node:url";
import { cellOf, offsetMeters, periodBounds, periodOf, productionRates } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig } from "../config";
import { auditWallet, changeWallet, getBalances, getLedger } from "../economy/wallet";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { productivePeriod } from "../test/outpost-spots";
import { forbiddenZonesAt } from "../world/forbidden";
import { objectsWithin } from "../world/generation";
import { hasOsm2pgsql, importOsm } from "../world/import";
import { loadObjectsConfig } from "../world/objects-config";
import { loadOutpostConfig } from "./config";
import { collectOutpost, listOutposts, OutpostError, placeOutpost } from "./service";

const fixture = fileURLToPath(new URL("../../test/fixtures/osm/liechtenstein-2013-08-03.osm.pbf", import.meta.url));
const osm2pgsqlAvailable = await hasOsm2pgsql();

const schaan = { lat: 47.1705, lng: 9.514 };
const vaduz = { lat: 47.1393, lng: 9.5228 };
const eschen = { lat: 47.2108, lng: 9.5205 };
const HOUR = 3_600_000;

describe.skipIf(!hasTestDatabase || !osm2pgsqlAvailable)("outposts (needs TEST_DATABASE_URL and osm2pgsql)", () => {
  let db: TestDatabase;
  const config = loadOutpostConfig();
  const { config: catalogue } = loadObjectsConfig();
  // A moment one hour into a period, so a couple of hours stay inside it. Objects are redrawn every
  // period, so the period is one where the spots below produce, not simply today's (set in beforeAll).
  let period = periodOf(Date.now(), catalogue.periodHours);
  let T0 = periodBounds(period, catalogue.periodHours).start + HOUR;

  const newPlayer = async (name: string) => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [name]);
    return rows[0]?.id ?? "";
  };
  const expectError = async (promise: Promise<unknown>, code: OutpostError["code"]) => {
    await expect(promise).rejects.toBeInstanceOf(OutpostError);
    await expect(promise).rejects.toMatchObject({ code });
  };

  beforeAll(async () => {
    db = await createTestDatabase();
    await importOsm(db.pool, db.url, fixture, true);
    period = await productivePeriod(db.pool, [schaan, vaduz, offsetMeters(vaduz, 900, 180)], period);
    T0 = periodBounds(period, catalogue.periodHours).start + HOUR;
  }, 120_000);

  afterAll(async () => {
    await db?.drop();
  });

  it("needs the player to be in that cell right now", async () => {
    const player = await newPlayer("Без позиції");
    await expectError(placeOutpost(db.pool, player, schaan, T0), "location_required");
    await savePlayerCell(db.pool, player, vaduz, "gps");
    await expectError(placeOutpost(db.pool, player, schaan, T0), "too_far");
    await db.pool.query("UPDATE player_location SET updated_at = now() - interval '1 hour' WHERE player_id = $1", [
      player,
    ]);
    await expectError(placeOutpost(db.pool, player, vaduz, T0), "location_required");
  });

  it("places the first outpost for free, in an allowed spot of the cell, not on the player", async () => {
    const player = await newPlayer("Перший");
    await savePlayerCell(db.pool, player, schaan, "gps");
    const outpost = await placeOutpost(db.pool, player, schaan, T0);
    expect(outpost.cell).toBe(cellOf(schaan));
    expect(cellOf(outpost)).toBe(outpost.cell);
    expect({ lat: outpost.lat, lng: outpost.lng }).not.toEqual(schaan);
    expect(await forbiddenZonesAt(db.pool, outpost)).toEqual([]);
    expect(Object.values(await getBalances(db.pool, player)).every((v) => v === 0)).toBe(true);
    expect(outpost.stored).toEqual({});
    expect(Object.keys(outpost.rates).length).toBeGreaterThan(0);
    for (const object of outpost.objects) expect(object.distance).toBeLessThanOrEqual(config.collectRadiusMeters);
  }, 60_000);

  it("accumulates lazily: stored = rate × hours", async () => {
    const player = await newPlayer("Накопичувач");
    await savePlayerCell(db.pool, player, vaduz, "gps");
    const placed = await placeOutpost(db.pool, player, vaduz, T0);
    const [later] = await listOutposts(db.pool, player, T0 + 2 * HOUR);
    for (const [resource, rate] of Object.entries(placed.rates)) {
      expect(later?.stored[resource as keyof typeof later.stored]).toBeCloseTo(
        Math.min(rate * 2, config.storageCap[resource as "gold"] ?? 0),
        6,
      );
    }
  }, 60_000);

  it("uses each period's objects across a period boundary", async () => {
    const player = await newPlayer("Через північ");
    await savePlayerCell(db.pool, player, eschen, "gps");
    const boundary = periodBounds(period, catalogue.periodHours).end;
    const placed = await placeOutpost(db.pool, player, eschen, boundary - HOUR);
    const location = { lat: placed.lat, lng: placed.lng };
    const before = productionRates(
      await objectsWithin(db.pool, location, config.collectRadiusMeters, period),
      catalogue,
    );
    const after = productionRates(
      await objectsWithin(db.pool, location, config.collectRadiusMeters, period + 1),
      catalogue,
    );
    const [view] = await listOutposts(db.pool, player, boundary + HOUR);
    const resources = new Set([...Object.keys(before), ...Object.keys(after)]);
    for (const resource of resources) {
      const key = resource as keyof typeof before;
      expect(view?.stored[key] ?? 0).toBeCloseTo((before[key] ?? 0) + (after[key] ?? 0), 6);
    }
  }, 60_000);

  it("stops at the storage cap", async () => {
    const player = await newPlayer("Забув про аванпост");
    await savePlayerCell(db.pool, player, schaan, "gps");
    await db.pool.query("DELETE FROM outposts WHERE cell = $1", [cellOf(schaan)]);
    await placeOutpost(db.pool, player, schaan, T0);
    const [view] = await listOutposts(db.pool, player, T0 + 30 * 24 * HOUR);
    const stored = Object.entries(view?.stored ?? {});
    expect(stored.length).toBeGreaterThan(0);
    for (const [resource, amount] of stored) {
      expect(amount).toBeLessThanOrEqual(config.storageCap[resource as "gold"] ?? 0);
    }
    expect(stored.some(([resource, amount]) => amount === config.storageCap[resource as "gold"])).toBe(true);
  }, 120_000);

  it("collects whole units into the wallet, only near the outpost", async () => {
    const player = await newPlayer("Збирач");
    await savePlayerCell(db.pool, player, offsetMeters(vaduz, 900, 180), "gps");
    const placed = await placeOutpost(db.pool, player, offsetMeters(vaduz, 900, 180), T0);

    await savePlayerCell(db.pool, player, eschen, "gps");
    await expectError(collectOutpost(db.pool, player, placed.id, T0 + 5 * HOUR), "too_far");

    await savePlayerCell(db.pool, player, offsetMeters(vaduz, 900, 180), "gps");
    const [ready] = await listOutposts(db.pool, player, T0 + 5 * HOUR);
    const { collected, outpost } = await collectOutpost(db.pool, player, placed.id, T0 + 5 * HOUR);
    expect(collected).toEqual(ready?.ready);
    expect(Object.keys(collected).length).toBeGreaterThan(0);
    const balances = await getBalances(db.pool, player);
    for (const [resource, amount] of Object.entries(collected)) expect(balances[resource as "gold"]).toBe(amount);
    for (const amount of Object.values(outpost.stored)) expect(amount).toBeLessThan(1);
    expect((await getLedger(db.pool, player))[0]).toMatchObject({
      reason: "outpost_collect",
      ref: `outpost:${placed.id}`,
    });
    expect(await auditWallet(db.pool, player)).toEqual([]);

    const again = await collectOutpost(db.pool, player, placed.id, T0 + 5 * HOUR);
    expect(again.collected).toEqual({});
  }, 60_000);

  it("charges for the next outposts, refuses without resources and respects the limit", async () => {
    const player = await newPlayer("Будівничий");
    const spots = [0, 1, 2, 3].map((i) => offsetMeters(eschen, 700 + i * 600, 90));
    await savePlayerCell(db.pool, player, spots[0] as never, "gps");
    await placeOutpost(db.pool, player, spots[0] as never, T0);

    await savePlayerCell(db.pool, player, spots[1] as never, "gps");
    await expectError(placeOutpost(db.pool, player, spots[1] as never, T0), "insufficient_resources");
    expect((await listOutposts(db.pool, player, T0)).length).toBe(1);

    await changeWallet(db.pool, player, { gold: 2000, wood: 20 }, { reason: "dev_grant" });
    await placeOutpost(db.pool, player, spots[1] as never, T0);
    expect(await getBalances(db.pool, player)).toMatchObject({ gold: 1500, wood: 15 });

    await savePlayerCell(db.pool, player, spots[2] as never, "gps");
    await placeOutpost(db.pool, player, spots[2] as never, T0);
    await savePlayerCell(db.pool, player, spots[3] as never, "gps");
    await expectError(placeOutpost(db.pool, player, spots[3] as never, T0), "limit_reached");
    expect(await getBalances(db.pool, player)).toMatchObject({ gold: 1000, wood: 10 });
  }, 120_000);

  it("allows one outpost per cell", async () => {
    const a = await newPlayer("Перший у комірці");
    const b = await newPlayer("Другий у комірці");
    const spot = offsetMeters(schaan, 1200, 270);
    await savePlayerCell(db.pool, a, spot, "gps");
    await savePlayerCell(db.pool, b, spot, "gps");
    await placeOutpost(db.pool, a, spot, T0);
    await expectError(placeOutpost(db.pool, b, spot, T0), "cell_taken");
  }, 60_000);
});

describe.skipIf(!hasTestDatabase)("outpost API guards", () => {
  let db: TestDatabase;
  let app: FastifyInstance;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
  });

  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  it("needs a login and hides the dev clock", async () => {
    expect((await app.inject({ method: "GET", url: "/outposts" })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/outposts", payload: { lat: 1, lng: 1 } })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/dev/clock" })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: "/dev/clock", payload: { offsetHours: 5 } })).statusCode).toBe(404);
  });
});
