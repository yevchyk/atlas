import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { listMigrations, migrationsDir, runMigrations } from "./migrate";

describe("migration files", () => {
  it("are named NNNN_snake_case.sql and start at 0001", async () => {
    const files = await listMigrations();
    expect(files[0]).toBe("0001_init.sql");
    files.forEach((file, index) => {
      expect(file.startsWith(String(index + 1).padStart(4, "0"))).toBe(true);
    });
  });
});

describe.skipIf(!hasTestDatabase)("runMigrations (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase({ migrate: false });
  });

  afterAll(async () => {
    await db?.drop();
  });

  it("applies every migration once and is idempotent", async () => {
    const all = await listMigrations();
    const first = await runMigrations(db.pool);
    expect(first.applied).toEqual(all);
    const second = await runMigrations(db.pool);
    expect(second.applied).toEqual([]);
    expect(second.skipped).toEqual(all);
  });

  it("enables PostGIS", async () => {
    const { rows } = await db.pool.query<{ version: string }>("SELECT postgis_version() AS version");
    expect(rows[0]?.version).toMatch(/^3\./);
  });

  it("creates the players table", async () => {
    const { rows } = await db.pool.query<{ name: string }>(
      "INSERT INTO players (name) VALUES ('Тестовий гравець') RETURNING name",
    );
    expect(rows[0]?.name).toBe("Тестовий гравець");
  });
  it("gives old castles the yard they had already built", async () => {
    const { rows: places } = await db.pool.query<{ id: string }>(
      `INSERT INTO field_places (id, key, map, spot) VALUES
        (gen_random_uuid(), 'castle:built', '{}', '{"x": 9000, "y": 16000}'),
        (gen_random_uuid(), 'castle:aside', '{}', '{"x": 9000, "y": 16000}'),
        (gen_random_uuid(), 'castle:middle', '{}', '{"x": 16000, "y": 16000}'),
        (gen_random_uuid(), 'castle:none', NULL, NULL),
        (gen_random_uuid(), 'lair:none', NULL, NULL)
       RETURNING id`,
    );
    const castle = async (hall: number, pieces: object[]) => {
      const { rows } = await db.pool.query<{ id: string }>(
        `WITH p AS (INSERT INTO players (name) VALUES ('Давній') RETURNING id)
         INSERT INTO castles (id, owner_id, faction, cell, cell_center, public_location, placed_at, accrued_at)
         SELECT gen_random_uuid(), p.id, 'iron-guild', 'old', c, c, now(), now()
         FROM p, (SELECT ST_SetSRID(ST_MakePoint(26, 50), 4326) AS c) q RETURNING id`,
      );
      const id = rows[0]?.id as string;
      await db.pool.query("INSERT INTO castle_buildings (castle_id, building, level) VALUES ($1, 'town-hall', $2)", [
        id,
        hall,
      ]);
      await db.pool.query("INSERT INTO castle_forts (castle_id, place_id, pieces) VALUES ($1, $2, $3)", [
        id,
        places[0]?.id,
        JSON.stringify(pieces),
      ]);
      return id;
    };
    const tower = (x: number, y: number) => ({ kind: "archer-tower", x, y });
    const young = await castle(1, [tower(2, 9)]);
    const second = await castle(2, []);
    const wide = await castle(1, [tower(1, 5)]);
    const rich = await castle(1, [tower(3, 3), tower(3, 4), tower(3, 5)]);
    const sql = await readFile(join(migrationsDir, "0051_castle_yard.sql"), "utf8");
    // The columns are there already; the rest runs again.
    await db.pool.query(sql.slice(0, sql.indexOf("-- Where on the earth")) + sql.slice(sql.indexOf("-- A river")));
    const { rows } = await db.pool.query<{ castle_id: string; level: number }>(
      "SELECT castle_id, level FROM castle_buildings WHERE building = 'masonry'",
    );
    const level = Object.fromEntries(rows.map((r) => [r.castle_id, r.level]));
    expect([young, second, wide, rich].map((id) => level[id])).toEqual([1, 2, 3, 3]);
    // A field that a river has pushed aside is cut again, unless somebody has built there.
    const { rows: again } = await db.pool.query<{ key: string }>(
      "SELECT key FROM field_places WHERE key LIKE '%before-0051' ORDER BY key",
    );
    expect(again.map((r) => r.key)).toEqual(["castle:aside:before-0051", "castle:none:before-0051"]);
  });
});
