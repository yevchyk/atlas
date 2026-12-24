import { cellCenter, cellOf, type LngLat } from "@atlas/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { type Drawn, drawTile } from "../test/tiles";
import { forbiddenZonesAt, placeInCell } from "./forbidden";
import { groundAt, learnGround } from "./ground";
import { getCellTerrain } from "./terrain";

const spot = { lat: 50.62, lng: 26.25 };
const cell = cellOf(spot);
const center = cellCenter(cell);
const box = (west: number, south: number, east: number, north: number): LngLat[][] => {
  const at = (x: number, y: number): LngLat => [center.lng + x / 70_600, center.lat + y / 111_000];
  return [[at(west, south), at(east, south), at(east, north), at(west, north)]];
};
/** Homes everywhere, a lake in the west of the cell and a cemetery in the east. */
const land: Drawn[] = [
  { layer: "landuse", tags: { class: "residential" }, area: box(-400, -400, 400, 400) },
  { layer: "water", tags: { class: "lake" }, area: box(-260, -260, -90, 260) },
  { layer: "landuse", tags: { class: "cemetery" }, area: box(90, -260, 260, 260) },
  { layer: "building", tags: { render_height: 9 }, area: box(0, 0, 20, 20) },
];

describe.skipIf(!hasTestDatabase)("the ground as the tiles of the map tell it (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let asked: string[] = [];
  let broken = false;
  beforeAll(async () => {
    db = await createTestDatabase();
  }, 60_000);
  afterAll(() => db?.drop());
  beforeEach(async () => {
    await db.pool.query("TRUNCATE map_tiles, map_areas, map_lines, map_points, world_cells");
    asked = [];
    broken = false;
    learnGround(db.pool, async (at) => {
      if (broken) throw new Error("no answer");
      asked.push(`${at.x}:${at.y}`);
      return drawTile(at, land);
    });
  });

  it("knows what a cell is and asks for every tile once", async () => {
    const [first] = await Promise.all([getCellTerrain(db.pool, cell), getCellTerrain(db.pool, cell)]);
    expect(first).toMatchObject({ terrain: "water", reason: "character" });
    expect(new Set(asked).size).toBe(asked.length);
    const before = asked.length;
    // Another server starts later: the tiles are in the database already.
    learnGround(db.pool, async () => {
      throw new Error("asked again");
    });
    expect(await groundAt(db.pool, spot, 300)).toBe("map");
    expect(asked).toHaveLength(before);
    const { rows } = await db.pool.query("SELECT DISTINCT tags FROM map_areas ORDER BY tags");
    expect(rows.map((r) => r.tags)).toEqual(
      expect.arrayContaining([{ natural: "water" }, { landuse: "cemetery" }, { landuse: "residential" }]),
    );
    expect(rows).toHaveLength(3);
  });

  it("puts nothing into a lake or a cemetery", async () => {
    const { allowedShare, points } = await placeInCell(db.pool, cell, { count: 30, seed: 7 });
    expect(allowedShare).toBeLessThan(0.75);
    expect(points).toHaveLength(30);
    for (const point of points) expect(await forbiddenZonesAt(db.pool, point)).toEqual([]);
    const inLake = { lat: center.lat, lng: center.lng - 150 / 70_600 };
    const atGraves = { lat: center.lat, lng: center.lng + 150 / 70_600 };
    expect(await forbiddenZonesAt(db.pool, inLake)).toEqual(["water"]);
    expect(await forbiddenZonesAt(db.pool, atGraves)).toEqual(["cemetery"]);
  });

  it("goes on without the map service and remembers nothing of what it did not learn", async () => {
    broken = true;
    expect(await getCellTerrain(db.pool, cell)).toMatchObject({ terrain: "meadow", reason: "fallback" });
    expect((await placeInCell(db.pool, cell, { count: 2, seed: 7 })).points).toHaveLength(2);
    const { rows } = await db.pool.query("SELECT 1 FROM world_cells UNION ALL SELECT 1 FROM map_tiles");
    expect(rows).toHaveLength(0);
  });
});
