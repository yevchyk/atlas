import { existsSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Pool } from "../db/pool";
import { hasOsm2pgsql, importOsm, osmStyleFile } from "./import";

/** A pool that records every query and must not be reached in these tests. */
function spyPool() {
  const query = vi.fn(async (_sql: string) => ({ rows: [], rowCount: 0 }));
  return { pool: { query } as unknown as Pool, query };
}

describe("OSM import (no database, no osm2pgsql needed)", () => {
  const path = process.env.PATH;

  afterEach(() => {
    process.env.PATH = path;
  });

  it("ships the osm2pgsql style next to the server", () => {
    expect(osmStyleFile.endsWith("osm/atlas.lua")).toBe(true);
    expect(existsSync(osmStyleFile)).toBe(true);
    // The import fills these three tables; terrain, forbidden zones and objects read them.
    const style = readFileSync(osmStyleFile, "utf8");
    for (const table of ["osm_areas", "osm_lines", "osm_points"]) expect(style).toContain(table);
  });

  it("refuses a missing file before touching the database", async () => {
    const { pool, query } = spyPool();
    await expect(importOsm(pool, "postgres://unused", "/no/such/extract.osm.pbf")).rejects.toThrow(
      "OSM file not found: /no/such/extract.osm.pbf",
    );
    expect(query).not.toHaveBeenCalled();
  });

  it("says osm2pgsql is missing when it is not on PATH", async () => {
    process.env.PATH = "/nonexistent-atlas-bin";
    expect(await hasOsm2pgsql()).toBe(false);
  });

  it("explains a missing osm2pgsql and keeps the terrain cache", async () => {
    process.env.PATH = "/nonexistent-atlas-bin";
    const { pool, query } = spyPool();
    await expect(importOsm(pool, "postgres://unused", osmStyleFile, true)).rejects.toThrow(
      /cannot run osm2pgsql \(is it installed\?\)/,
    );
    // PostGIS is ensured first, but world_cells is only cleared after a successful import.
    expect(query.mock.calls.map((call) => call[0])).toEqual(["CREATE EXTENSION IF NOT EXISTS postgis"]);
  });
});
