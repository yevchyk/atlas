import { type CellId, cellNeighbors, cellOf, cellSteps, type LatLng } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig } from "../config";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { presenceProblem } from "./presence";
import { getPlayerCell, savePlayerCell } from "./store";

/** Distinctive coordinates: easy to search for anywhere in the database. */
const spot: LatLng = { lat: 50.4501337, lng: 30.5234271 };
const limits = { maxAgeMinutes: 10, maxSteps: 2 };

/** A cell exactly `steps` cells away from `origin` (walks outwards one neighbour at a time). */
function cellAtSteps(origin: CellId, steps: number): CellId {
  let current = origin;
  for (let i = 0; i < steps; i++) {
    const next = cellNeighbors(current).find((c) => cellSteps(origin, c) === i + 1);
    if (!next) throw new Error(`no cell at ${i + 1} steps`);
    current = next;
  }
  return current;
}

describe.skipIf(!hasTestDatabase)("player location: presence and privacy (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let playerId = "";
  let otherId = "";

  const newPlayer = async (name: string) =>
    (await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [name])).rows[0]?.id ??
    "";
  const ageLocation = (id: string, minutes: number) =>
    db.pool.query(`UPDATE player_location SET updated_at = now() - make_interval(secs => $2) WHERE player_id = $1`, [
      id,
      minutes * 60,
    ]);

  beforeAll(async () => {
    db = await createTestDatabase();
    playerId = await newPlayer("Мандрівниця");
    otherId = await newPlayer("Сусід");
  });

  beforeEach(async () => {
    await db.pool.query("DELETE FROM player_location");
  });

  afterAll(async () => {
    await db?.drop();
  });

  describe("store", () => {
    it("knows nothing about a player who never reported", async () => {
      expect(await getPlayerCell(db.pool, playerId)).toBeNull();
    });

    it("keeps only the latest cell: one row per player, no history", async () => {
      const first = await savePlayerCell(db.pool, playerId, spot, "gps");
      const elsewhere = { lat: 50.46, lng: 30.53 };
      const second = await savePlayerCell(db.pool, playerId, elsewhere, "simulator");
      expect(first).toBe(cellOf(spot));
      expect(second).toBe(cellOf(elsewhere));

      const { rows } = await db.pool.query("SELECT * FROM player_location WHERE player_id = $1", [playerId]);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ cell: second, source: "simulator" });
      expect(await getPlayerCell(db.pool, playerId)).toMatchObject({ cell: second, source: "simulator" });
    });

    it("stores the cell and nothing finer: no coordinate columns", async () => {
      const { rows } = await db.pool.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'player_location' ORDER BY column_name`,
      );
      expect(rows.map((r) => r.column_name)).toEqual(["cell", "player_id", "source", "updated_at"]);
    });

    it("one player's report never moves another player", async () => {
      await savePlayerCell(db.pool, otherId, { lat: 50.5, lng: 30.6 }, "gps");
      await savePlayerCell(db.pool, playerId, spot, "gps");
      expect((await getPlayerCell(db.pool, otherId))?.cell).toBe(cellOf({ lat: 50.5, lng: 30.6 }));
    });
  });

  describe("presenceProblem", () => {
    const here = cellOf(spot);

    it("asks for a location when the player never reported one", async () => {
      expect(await presenceProblem(db.pool, playerId, here, limits)).toBe("location_required");
    });

    it("accepts a fresh report in the same cell", async () => {
      await savePlayerCell(db.pool, playerId, spot, "gps");
      expect(await presenceProblem(db.pool, playerId, here, limits)).toBeNull();
    });

    it("accepts a target exactly maxSteps away and refuses one step further", async () => {
      await savePlayerCell(db.pool, playerId, spot, "gps");
      const edge = cellAtSteps(here, limits.maxSteps);
      const beyond = cellAtSteps(here, limits.maxSteps + 1);
      expect(cellSteps(here, edge)).toBe(limits.maxSteps);
      expect(cellSteps(here, beyond)).toBe(limits.maxSteps + 1);
      expect(await presenceProblem(db.pool, playerId, edge, limits)).toBeNull();
      expect(await presenceProblem(db.pool, playerId, beyond, limits)).toBe("too_far");
    });

    it("treats a cell on the other side of the world as too far instead of throwing", async () => {
      await savePlayerCell(db.pool, playerId, spot, "gps");
      const antipode = cellOf({ lat: -50.45, lng: -149.48 });
      expect(await presenceProblem(db.pool, playerId, antipode, limits)).toBe("too_far");
    });

    it("trusts a report a little younger than maxAgeMinutes and not one older", async () => {
      await savePlayerCell(db.pool, playerId, spot, "gps");
      await ageLocation(playerId, limits.maxAgeMinutes - 1);
      expect(await presenceProblem(db.pool, playerId, here, limits)).toBeNull();
      await ageLocation(playerId, limits.maxAgeMinutes + 1);
      expect(await presenceProblem(db.pool, playerId, here, limits)).toBe("location_required");
    });

    it("a stale report is 'location_required' even when the cell matches", async () => {
      await savePlayerCell(db.pool, playerId, spot, "gps");
      await ageLocation(playerId, 60 * 24);
      expect(await presenceProblem(db.pool, playerId, here, limits)).toBe("location_required");
    });

    it("another player standing here does not make this player present", async () => {
      await savePlayerCell(db.pool, otherId, spot, "gps");
      expect(await presenceProblem(db.pool, playerId, here, limits)).toBe("location_required");
    });
  });

  describe("privacy across the whole database (CLAUDE.md rule 7)", () => {
    let app: FastifyInstance;
    let cookie = "";

    beforeAll(async () => {
      app = buildApp({ config: loadConfig({}), pool: db.pool });
      const registered = await app.inject({
        method: "POST",
        url: "/auth/register",
        payload: { email: "privacy@test.dev", password: "correct horse battery", name: "Тиха" },
      });
      const setCookie = registered.headers["set-cookie"];
      cookie = ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";
    });

    afterAll(async () => {
      await app?.close();
    });

    async function publicTables(): Promise<string[]> {
      const { rows } = await db.pool.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> 'spatial_ref_sys'`,
      );
      return rows.map((r) => r.table_name);
    }

    it("reported GPS coordinates are not written anywhere, as text or as a point", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/location",
        headers: { cookie },
        payload: { ...spot, accuracy: 7, source: "gps" },
      });
      expect(response.statusCode).toBe(200);
      const stored = await db.pool.query("SELECT count(*)::int AS n FROM player_location");
      expect(stored.rows[0]?.n).toBe(1);

      // As text: any row of any table that mentions the coordinates' digits.
      const needles = [String(spot.lat).slice(0, 7), String(spot.lng).slice(0, 7)];
      const leaks: string[] = [];
      for (const table of await publicTables()) {
        const { rows } = await db.pool.query<{ row: string }>(`SELECT t::text AS row FROM "${table}" t`);
        for (const { row } of rows) {
          if (needles.some((n) => row.includes(n))) leaks.push(`${table}: ${row}`);
        }
      }
      expect(leaks).toEqual([]);

      // As a point: any geometry or geography value within 5 m of where the player stood.
      const { rows: geoColumns } = await db.pool.query<{ table_name: string; column_name: string }>(
        `SELECT table_name, column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND udt_name IN ('geometry', 'geography')`,
      );
      for (const { table_name, column_name } of geoColumns) {
        const { rows } = await db.pool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM "${table_name}"
           WHERE ST_DWithin("${column_name}"::geography, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, 5)`,
          [spot.lng, spot.lat],
        );
        expect(rows[0]?.n, `${table_name}.${column_name}`).toBe(0);
      }
    });

    it("no table has a column for raw coordinates or GPS accuracy", async () => {
      const { rows } = await db.pool.query<{ table_name: string; column_name: string }>(
        `SELECT table_name, column_name FROM information_schema.columns
         WHERE table_schema = 'public'
           AND column_name ~* '^(lat|lng|lon|latitude|longitude|accuracy|altitude|heading)$'`,
      );
      expect(rows).toEqual([]);
    });

    it("points are stored only for places, never in a per-player table", async () => {
      // A new table with a geometry/geography column must be a place that other players may see
      // (or the castle's cell centre, see migration 0014). Add it here only after checking rule 7.
      // The ground itself (migration 0037) tells of rivers and railways, a whole map tile at a time.
      // Guards stand at the sights everybody knows; the table does not say who has put them there.
      const places = new Set([
        "castles",
        "outposts",
        "world_objects",
        "guards",
        "map_areas",
        "map_lines",
        "map_points",
      ]);
      const { rows } = await db.pool.query<{ table_name: string; column_name: string }>(
        `SELECT table_name, column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND udt_name IN ('geometry', 'geography')
           AND table_name NOT IN ('geometry_columns', 'geography_columns')`,
      );
      const unexpected = rows.filter((r) => !places.has(r.table_name)).map((r) => `${r.table_name}.${r.column_name}`);
      expect(unexpected).toEqual([]);
      const { rows: named } = await db.pool.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'guards' AND (udt_name = 'uuid' OR column_name ~ 'player')`,
      );
      expect(named).toEqual([]);
    });
  });
});
