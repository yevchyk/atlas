import { fileURLToPath } from "node:url";
import { type CellId, cellNeighbors, cellOf, type LatLng, offsetMeters } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig } from "../config";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { forbiddenZonesAt, placeInCell } from "./forbidden";
import { hasOsm2pgsql, importOsm } from "./import";

const fixture = fileURLToPath(new URL("../../test/fixtures/osm/liechtenstein-2013-08-03.osm.pbf", import.meta.url));
const osm2pgsqlAvailable = await hasOsm2pgsql();

/** Real features in the Liechtenstein 2013 extract. */
const real = {
  railway: { lat: 47.178269, lng: 9.51796 },
  cemetery: { lat: 47.168292, lng: 9.513307 },
  vaduzCastle: { lat: 47.139556, lng: 9.52415 }, // the prince's residence, access=private
  memorial: { lat: 47.169542, lng: 9.493902 },
  rhine: { lat: 47.101095, lng: 9.519526 },
  helipad: { lat: 47.068107, lng: 9.480769 },
  malbun: { lat: 47.1017, lng: 9.61 },
};

/**
 * The extract has no military sites and no motorways, so the test adds one of each (marked synthetic).
 * Military: an 800 m square, larger than a cell. Motorway: an east-west line.
 */
const militaryCenter = { lat: 47.1943, lng: 9.5601 };
const motorwayLat = 47.0606;

function square(center: LatLng, side: number): string {
  const sw = offsetMeters(offsetMeters(center, side / 2, 180), side / 2, 270);
  const ne = offsetMeters(offsetMeters(center, side / 2, 0), side / 2, 90);
  return `MULTIPOLYGON(((${sw.lng} ${sw.lat}, ${ne.lng} ${sw.lat}, ${ne.lng} ${ne.lat}, ${sw.lng} ${ne.lat}, ${sw.lng} ${sw.lat})))`;
}

describe.skipIf(!hasTestDatabase || !osm2pgsqlAvailable)(
  "forbidden zones (needs TEST_DATABASE_URL and osm2pgsql)",
  () => {
    let db: TestDatabase;

    beforeAll(async () => {
      db = await createTestDatabase();
      await importOsm(db.pool, db.url, fixture, true);
      await db.pool.query(
        `INSERT INTO osm_areas (osm_id, tags, geom) VALUES (-900000001, '{"landuse": "military", "synthetic": "test"}', ST_GeomFromText($1, 4326))`,
        [square(militaryCenter, 800)],
      );
      await db.pool.query(
        `INSERT INTO osm_lines (osm_id, tags, geom)
       VALUES (900000001, '{"highway": "motorway", "synthetic": "test"}', ST_MakeLine(ST_MakePoint(9.51, $1), ST_MakePoint(9.535, $1)))`,
        [motorwayLat],
      );
    }, 120_000);

    afterAll(async () => {
      await db?.drop();
    });

    const zonesAt = (point: LatLng) => forbiddenZonesAt(db.pool, point);

    it("finds the real railway, cemetery, private castle, memorial, river and helipad", async () => {
      expect(await zonesAt(real.railway)).toContain("railway");
      expect(await zonesAt(real.cemetery)).toContain("cemetery");
      expect(await zonesAt(real.vaduzCastle)).toContain("private");
      expect(await zonesAt(real.memorial)).toContain("memorial");
      expect(await zonesAt(real.rhine)).toContain("river");
      expect(await zonesAt(real.helipad)).toContain("aerodrome");
    });

    it("leaves ordinary places alone", async () => {
      expect(await zonesAt(real.malbun)).toEqual([]);
    });

    it("applies each zone's buffer", async () => {
      const onMotorway = { lat: motorwayLat, lng: 9.52 };
      expect(await zonesAt(offsetMeters(onMotorway, 20, 0))).toContain("motorway");
      expect(await zonesAt(offsetMeters(onMotorway, 45, 0))).not.toContain("motorway");

      // Military: 400 m from the centre is the edge; the buffer is 100 m.
      expect(await zonesAt(militaryCenter)).toContain("military");
      expect(await zonesAt(offsetMeters(militaryCenter, 480, 0))).toContain("military");
      expect(await zonesAt(offsetMeters(militaryCenter, 560, 0))).not.toContain("military");

      expect(await zonesAt(offsetMeters(real.memorial, 10, 90))).toContain("memorial");
    });

    it("never places objects in a forbidden zone", async () => {
      const cells = new Set<CellId>();
      for (const point of [
        ...Object.values(real),
        offsetMeters(militaryCenter, 450, 0),
        { lat: motorwayLat, lng: 9.52 },
      ]) {
        for (const cell of cellNeighbors(cellOf(point))) cells.add(cell);
        cells.add(cellOf(point));
      }

      let placed = 0;
      let crossingFeatures = 0;
      let seed = 1;
      for (const cell of cells) {
        const placement = await placeInCell(db.pool, cell, { count: 8, seed: seed++ });
        if (placement.allowedShare < 0.999) crossingFeatures++;
        for (const point of placement.points) {
          expect(cellOf(point), "point inside its cell").toBe(cell);
          expect(await zonesAt(point), `point ${point.lat},${point.lng} in ${cell}`).toEqual([]);
          placed++;
        }
      }
      // Sanity: the check ran on many points, and many of those cells really had forbidden parts.
      expect(placed).toBeGreaterThan(300);
      expect(crossingFeatures).toBeGreaterThan(10);
    }, 120_000);

    it("places nothing in a cell that is forbidden as a whole", async () => {
      const placement = await placeInCell(db.pool, cellOf(militaryCenter), { count: 5, seed: 7 });
      expect(placement.allowedShare).toBe(0);
      expect(placement.points).toEqual([]);
    });

    it("is deterministic: same seed, same points", async () => {
      const cell = cellOf(real.railway);
      const a = await placeInCell(db.pool, cell, { count: 5, seed: 11 });
      const b = await placeInCell(db.pool, cell, { count: 5, seed: 11 });
      const c = await placeInCell(db.pool, cell, { count: 5, seed: 12 });
      expect(a.points).toHaveLength(5);
      expect(b.points).toEqual(a.points);
      expect(c.points).not.toEqual(a.points);
    });
  },
);

describe.skipIf(!hasTestDatabase)("forbidden zones without OSM data", () => {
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

  it("allows the whole cell", async () => {
    const cell = cellOf({ lat: 50.4501, lng: 30.5234 });
    const placement = await placeInCell(db.pool, cell, { count: 4, seed: 3 });
    expect(placement.allowedShare).toBe(1);
    expect(placement.points.map((p) => cellOf(p))).toEqual([cell, cell, cell, cell]);
  });

  it("hides the Lab endpoint outside dev mode", async () => {
    const response = await app.inject({ method: "GET", url: "/dev/world/forbidden?lat=47.14&lng=9.52" });
    expect(response.statusCode).toBe(404);
  });
});
