import { fileURLToPath } from "node:url";
import { cellOf, distanceMeters, parentCell } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig } from "../config";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { forbiddenZonesAt } from "../world/forbidden";
import { hasOsm2pgsql, importOsm } from "../world/import";
import { loadCastleRules } from "./config";
import { CastleError, castlesNear, getCastle, placeCastle, relocateCastle } from "./service";

const fixture = fileURLToPath(new URL("../../test/fixtures/osm/liechtenstein-2013-08-03.osm.pbf", import.meta.url));
const osm2pgsqlAvailable = await hasOsm2pgsql();

const schaan = { lat: 47.1705, lng: 9.514 };
const vaduz = { lat: 47.1393, lng: 9.5228 };
const eschen = { lat: 47.2108, lng: 9.5205 };
const triesen = { lat: 47.1076, lng: 9.5276 };
const railway = { lat: 47.178269, lng: 9.51796 };
const DAY = 86_400_000;

describe.skipIf(!hasTestDatabase || !osm2pgsqlAvailable)("castles (needs TEST_DATABASE_URL and osm2pgsql)", () => {
  let db: TestDatabase;
  const rules = loadCastleRules();
  const T0 = Date.UTC(2026, 11, 1);

  const newPlayer = async (name: string, at?: { lat: number; lng: number }) => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [name]);
    const id = rows[0]?.id ?? "";
    if (at) await savePlayerCell(db.pool, id, at, "gps");
    return id;
  };
  const expectError = async (promise: Promise<unknown>, code: CastleError["code"]) => {
    await expect(promise).rejects.toBeInstanceOf(CastleError);
    await expect(promise).rejects.toMatchObject({ code });
  };

  beforeAll(async () => {
    db = await createTestDatabase();
    await importOsm(db.pool, db.url, fixture, true);
  }, 120_000);

  afterAll(async () => {
    await db?.drop();
  });

  it("is placed where the player stands, and shown at a point of the coarser cell", async () => {
    const player = await newPlayer("Засновник", schaan);
    const castle = await placeCastle(db.pool, player, schaan, "grove-wardens", T0);
    expect(castle.faction).toBe("grove-wardens");
    expect(castle).not.toHaveProperty("cell");
    expect(cellOf(castle, rules.publicResolution)).toBe(parentCell(cellOf(schaan), rules.publicResolution));
    expect({ lat: castle.lat, lng: castle.lng }).not.toEqual(schaan);
    expect(await forbiddenZonesAt(db.pool, castle)).toEqual([]);
    expect(await getCastle(db.pool, player)).toEqual(castle);
    // The first move is free.
    expect(castle.relocateAfter).toBe(new Date(T0).toISOString());
  }, 60_000);

  it("needs the player there now", async () => {
    const player = await newPlayer("Здалеку");
    await expectError(placeCastle(db.pool, player, eschen, "iron-guild", T0), "location_required");
    await savePlayerCell(db.pool, player, vaduz, "gps");
    await expectError(placeCastle(db.pool, player, eschen, "iron-guild", T0), "too_far");
  });

  it("allows one castle per player and only known factions", async () => {
    const player = await newPlayer("Двічі", eschen);
    await expectError(placeCastle(db.pool, player, eschen, "no-such-faction", T0), "unknown_faction");
    await placeCastle(db.pool, player, eschen, "iron-guild", T0);
    await expectError(placeCastle(db.pool, player, eschen, "iron-guild", T0), "castle_exists");
  }, 60_000);

  it("keeps out of forbidden zones, and apart from the castle of a neighbour", async () => {
    const onRails = await newPlayer("На коліях", railway);
    await expectError(placeCastle(db.pool, onRails, railway, "aether-forge", T0), "forbidden_zone");
    // It says why and where to go, not just "no".
    await expect(placeCastle(db.pool, onRails, railway, "aether-forge", T0)).rejects.toThrow(
      /^Тут залізниця, замок не стане\. Можна за \d+ м на /,
    );
    const near = await castlesNear(db.pool, onRails, schaan, 3000);
    const neighbour = await placeCastle(db.pool, await newPlayer("Сусід", schaan), schaan, "aether-forge", T0);
    for (const other of near) expect(distanceMeters(neighbour, other)).toBeGreaterThan(rules.minDistanceMeters * 0.99);
  }, 60_000);

  it("moves once at will and then only after the cooldown, keeping the faction", async () => {
    const player = await newPlayer("Кочівник", vaduz);
    const placed = await placeCastle(db.pool, player, vaduz, "aether-forge", T0);
    await savePlayerCell(db.pool, player, triesen, "gps");
    const first = await relocateCastle(db.pool, player, triesen, T0 + DAY);
    expect(first.relocateAfter).toBe(new Date(T0 + DAY + rules.relocateCooldownDays * DAY).toISOString());
    await expectError(relocateCastle(db.pool, player, triesen, T0 + 2 * DAY), "relocate_cooldown");
    const later = T0 + DAY + rules.relocateCooldownDays * DAY;
    const moved = await relocateCastle(db.pool, player, triesen, later);
    expect(moved.id).toBe(placed.id);
    expect(moved.faction).toBe("aether-forge");
    expect(cellOf(moved, rules.publicResolution)).toBe(parentCell(cellOf(triesen), rules.publicResolution));
    expect(moved.placedAt).toBe(new Date(later).toISOString());
    await expectError(relocateCastle(db.pool, await newPlayer("Без замку", vaduz), vaduz, later), "no_castle");
  }, 60_000);

  it("shows other castles only at their public points", async () => {
    const viewer = await newPlayer("Глядач", schaan);
    const near = await castlesNear(db.pool, viewer, schaan, 3000);
    expect(near.length).toBeGreaterThan(0);
    for (const castle of near) {
      expect(Object.keys(castle).sort()).toEqual([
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
      expect(castle.mine).toBe(false);
    }
    expect(near.map((c) => c.distance)).toEqual([...near.map((c) => c.distance)].sort((a, b) => a - b));
  });

  describe("over HTTP", () => {
    let app: FastifyInstance;
    beforeAll(async () => {
      app = buildApp({ config: { ...loadConfig(), devMode: true }, pool: db.pool });
      await app.ready();
    });
    afterAll(async () => {
      await app?.close();
    });

    it("needs a login and lists factions for a new castle", async () => {
      expect((await app.inject({ method: "GET", url: "/castle" })).statusCode).toBe(401);
      const login = await app.inject({ method: "POST", url: "/auth/dev-login" });
      const cookie = login.headers["set-cookie"];
      const res = await app.inject({ method: "GET", url: "/castle", headers: { cookie: String(cookie) } });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ castle: null, factions: rules.factions });
      const bad = await app.inject({
        method: "POST",
        url: "/castle",
        headers: { cookie: String(cookie) },
        payload: { lat: 47.2, lng: 9.5 },
      });
      // Without a faction the castle takes the nation of its owner, and this player has none yet.
      expect(bad.json()).toMatchObject({ error: "no_nation" });
    });
  });
});
