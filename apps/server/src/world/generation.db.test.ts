import { fileURLToPath } from "node:url";
import { cellOf, cellsWithinRadius } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig } from "../config";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { forbiddenZonesAt } from "./forbidden";
import { generateCell, getCellObjects, getObjectsAround } from "./generation";
import { hasOsm2pgsql, importOsm } from "./import";

const fixture = fileURLToPath(new URL("../../test/fixtures/osm/liechtenstein-2013-08-03.osm.pbf", import.meta.url));
const osm2pgsqlAvailable = await hasOsm2pgsql();

/** Schaan: town, railway, cemetery, forest and the Rhine valley within a kilometre. */
const schaan = { lat: 47.1705, lng: 9.514 };
const PERIOD = 20_430;

describe.skipIf(!hasTestDatabase || !osm2pgsqlAvailable)(
  "world generation (needs TEST_DATABASE_URL and osm2pgsql)",
  () => {
    let db: TestDatabase;
    let devApp: FastifyInstance;
    let app: FastifyInstance;

    beforeAll(async () => {
      db = await createTestDatabase();
      await importOsm(db.pool, db.url, fixture, true);
      devApp = buildApp({ config: loadConfig({ ATLAS_DEV_MODE: "true" }), pool: db.pool });
      app = buildApp({ config: loadConfig({}), pool: db.pool });
    }, 120_000);

    afterAll(async () => {
      await devApp?.close();
      await app?.close();
      await db?.drop();
    });

    it("gives the same objects to two requests in one period", async () => {
      const cell = cellOf(schaan);
      const first = await getCellObjects(db.pool, cell, PERIOD);
      const second = await getCellObjects(db.pool, cell, PERIOD);
      expect(first.objects.length).toBeGreaterThan(0);
      expect(second).toEqual(first);
    });

    it("draws the same objects again even without the cache", async () => {
      const cell = cellOf({ lat: 47.1757, lng: 9.5115 });
      const stored = await getCellObjects(db.pool, cell, PERIOD);
      await db.pool.query("DELETE FROM world_cell_generations WHERE cell = $1", [cell]);
      const redrawn = await generateCell(db.pool, cell, PERIOD);
      expect(redrawn.objects).toEqual(stored.objects);
    });

    it("stores a cell once even when asked concurrently", async () => {
      const cell = cellOf({ lat: 47.1943, lng: 9.5601 });
      const results = await Promise.all(Array.from({ length: 5 }, () => getCellObjects(db.pool, cell, PERIOD)));
      for (const result of results) expect(result.objects).toEqual(results[0]?.objects);
      const { rows } = await db.pool.query("SELECT count(*)::int AS n FROM world_cell_generations WHERE cell = $1", [
        cell,
      ]);
      expect(rows[0].n).toBe(1);
    });

    it("redraws the world in the next period", async () => {
      const around = async (period: number) => (await getObjectsAround(db.pool, schaan, 600, period)).objects;
      const now = await around(PERIOD);
      const next = await around(PERIOD + 1);
      expect(next.map((o) => [o.kind, o.lat, o.lng])).not.toEqual(now.map((o) => [o.kind, o.lat, o.lng]));
    });

    it("keeps the minimum density, inside the cell and outside forbidden zones", async () => {
      const cells = cellsWithinRadius(schaan, 1000);
      let checked = 0;
      for (const cell of cells) {
        const result = await getCellObjects(db.pool, cell, PERIOD);
        if (result.allowedShare >= 0.05) expect(result.objects.length, `cell ${cell}`).toBeGreaterThanOrEqual(1);
        else expect(result.objects).toEqual([]);
        for (const object of result.objects) {
          expect(cellOf(object)).toBe(cell);
          expect(await forbiddenZonesAt(db.pool, object), `${object.id} at ${object.lat},${object.lng}`).toEqual([]);
          checked++;
        }
      }
      expect(cells.length).toBeGreaterThan(25);
      expect(checked).toBeGreaterThan(cells.length);
    }, 120_000);

    it("follows the terrain: sawmills are the most common object in a forest", async () => {
      const kinds = new Map<string, number>();
      for (let period = PERIOD; period < PERIOD + 6; period++) {
        const { objects } = await getObjectsAround(db.pool, { lat: 47.1943, lng: 9.5601 }, 400, period);
        for (const object of objects) kinds.set(object.kind, (kinds.get(object.kind) ?? 0) + 1);
      }
      // The most common object around a forest is the sawmill.
      const ranked = [...kinds.entries()].sort((a, b) => b[1] - a[1]);
      expect(ranked[0]?.[0]).toBe("sawmill");
    }, 60_000);

    it("lists objects only in dev mode", async () => {
      const hidden = await app.inject({ method: "GET", url: `/dev/world/objects?lat=${schaan.lat}&lng=${schaan.lng}` });
      expect(hidden.statusCode).toBe(404);
      const shown = await devApp.inject({
        method: "GET",
        url: `/dev/world/objects?lat=${schaan.lat}&lng=${schaan.lng}&radius=300&period=${PERIOD}`,
      });
      expect(shown.statusCode).toBe(200);
      const body = shown.json() as { period: number; objects: Array<{ distance: number }> };
      expect(body.period).toBe(PERIOD);
      const distances = body.objects.map((o) => o.distance);
      expect(distances).toEqual([...distances].sort((a, b) => a - b));
    });
  },
);
