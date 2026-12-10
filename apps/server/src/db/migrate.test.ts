import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { listMigrations, runMigrations } from "./migrate";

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
});
