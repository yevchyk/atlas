import { fileURLToPath } from "node:url";
import { cellOf } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig } from "../config";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { hasOsm2pgsql, importOsm } from "./import";
import { getCellTerrain } from "./terrain";

const fixture = fileURLToPath(new URL("../../test/fixtures/osm/liechtenstein-2013-08-03.osm.pbf", import.meta.url));

const osm2pgsqlAvailable = await hasOsm2pgsql();
if (hasTestDatabase && !osm2pgsqlAvailable && process.env.REQUIRE_DB_TESTS === "true") {
  throw new Error("REQUIRE_DB_TESTS=true but osm2pgsql is not installed");
}

/**
 * Real OSM data (Liechtenstein, 2013). Each point was checked against the map: what is actually there.
 * `reason` pins down which rule decided, so a rules change that gets the right answer by accident shows up.
 */
const points = [
  { name: "Vaduz, Städtle (town centre)", lat: 47.1393, lng: 9.5228, terrain: "center", reason: "center" },
  { name: "Schaan, shopping area", lat: 47.1757, lng: 9.5115, terrain: "center", reason: "dominant" },
  { name: "Schaan, residential streets", lat: 47.164, lng: 9.5093, terrain: "residential", reason: "dominant" },
  { name: "Eschen village", lat: 47.2108, lng: 9.5205, terrain: "residential", reason: "dominant" },
  {
    name: "Gamprin village (no landuse mapped)",
    lat: 47.2191,
    lng: 9.5102,
    terrain: "residential",
    reason: "settlement",
  },
  { name: "Eschen industrial zone", lat: 47.2074, lng: 9.5326, terrain: "industrial", reason: "dominant" },
  { name: "Eschnerberg forest", lat: 47.1943, lng: 9.5601, terrain: "forest", reason: "dominant" },
  { name: "Forest above Balzers", lat: 47.0606, lng: 9.522, terrain: "forest", reason: "dominant" },
  { name: "Rhine at Vaduz", lat: 47.1475, lng: 9.502, terrain: "water", reason: "dominant" },
  { name: "Fields in the Rhine valley", lat: 47.19, lng: 9.515, terrain: "meadow", reason: "fallback" },
  { name: "Malbun, Alpine resort", lat: 47.1017, lng: 9.61, terrain: "mountains", reason: "mountains" },
  { name: "Below Naafkopf", lat: 47.058, lng: 9.595, terrain: "mountains", reason: "mountains" },
] as const;

describe.skipIf(!hasTestDatabase || !osm2pgsqlAvailable)(
  "terrain from OSM (needs TEST_DATABASE_URL and osm2pgsql)",
  () => {
    let db: TestDatabase;
    let app: FastifyInstance;

    beforeAll(async () => {
      db = await createTestDatabase();
      await importOsm(db.pool, db.url, fixture, true);
      app = buildApp({ config: loadConfig({}), pool: db.pool });
    }, 120_000);

    afterAll(async () => {
      await app?.close();
      await db?.drop();
    });

    it("imports areas, lines and points", async () => {
      const { rows } = await db.pool.query<{ areas: number; lines: number; points: number }>(
        `SELECT (SELECT count(*) FROM osm_areas)::int AS areas, (SELECT count(*) FROM osm_lines)::int AS lines,
              (SELECT count(*) FROM osm_points)::int AS points`,
      );
      expect(rows[0]?.areas).toBeGreaterThan(100);
      expect(rows[0]?.lines).toBeGreaterThan(1000);
      expect(rows[0]?.points).toBeGreaterThan(10);
    });

    it.each(points)("$name → $terrain", async (point) => {
      const result = await getCellTerrain(db.pool, cellOf(point));
      expect({ terrain: result.terrain, reason: result.reason }).toEqual({
        terrain: point.terrain,
        reason: point.reason,
      });
    });

    it("caches classified cells and reuses them", async () => {
      const cell = cellOf({ lat: 47.1943, lng: 9.5601 });
      await getCellTerrain(db.pool, cell);
      await db.pool.query("UPDATE world_cells SET terrain = 'cached-marker' WHERE cell = $1", [cell]);
      expect((await getCellTerrain(db.pool, cell)).terrain).toBe("cached-marker");
    });

    it("recomputes a cell when the rules changed", async () => {
      const cell = cellOf({ lat: 47.0606, lng: 9.522 });
      await getCellTerrain(db.pool, cell);
      await db.pool.query("UPDATE world_cells SET terrain = 'stale', rules_hash = 'old' WHERE cell = $1", [cell]);
      expect((await getCellTerrain(db.pool, cell)).terrain).toBe("forest");
    });

    it("serves terrain around a point, nearest cell first", async () => {
      const response = await app.inject({ method: "GET", url: "/world/terrain?lat=47.1393&lng=9.5228&radius=700" });
      expect(response.statusCode).toBe(200);
      const body = response.json() as { cells: Array<{ cell: string; terrain: string }> };
      expect(body.cells.length).toBeGreaterThan(6);
      expect(body.cells[0]).toMatchObject({ cell: cellOf({ lat: 47.1393, lng: 9.5228 }), terrain: "center" });
    });

    it("rejects radii over 1 km and bad cells", async () => {
      const far = await app.inject({ method: "GET", url: "/world/terrain?lat=47.1&lng=9.5&radius=5000" });
      expect(far.statusCode).toBe(400);
      const bad = await app.inject({ method: "GET", url: "/world/cells/nope" });
      expect(bad.statusCode).toBe(400);
      const region = await app.inject({ method: "GET", url: `/world/cells/${cellOf({ lat: 47.1, lng: 9.5 }, 7)}` });
      expect(region.statusCode).toBe(400);
    });
  },
);

describe.skipIf(!hasTestDatabase)("terrain without imported OSM data", () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });

  afterAll(async () => {
    await db?.drop();
  });

  it("falls back to meadow and caches nothing", async () => {
    const result = await getCellTerrain(db.pool, cellOf({ lat: 50.4501, lng: 30.5234 }));
    expect(result).toMatchObject({ terrain: "meadow", reason: "fallback" });
    const { rows } = await db.pool.query("SELECT count(*)::int AS n FROM world_cells");
    expect(rows[0].n).toBe(0);
  });
});
