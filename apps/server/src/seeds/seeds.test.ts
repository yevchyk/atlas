import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { findScenario, runScenario, scenarios } from "./index";
import { seedIds } from "./types";

describe("seed scenarios", () => {
  it("have unique kebab-case names", () => {
    const names = scenarios.map((s) => s.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  });
});

describe.skipIf(!hasTestDatabase)("running scenarios (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(async () => {
    await db?.drop();
  });

  it("empty-player creates exactly one player", async () => {
    const scenario = findScenario("empty-player");
    if (!scenario) throw new Error("missing scenario");
    await runScenario(db.pool, scenario);
    await runScenario(db.pool, scenario); // running twice resets first
    const { rows } = await db.pool.query<{ id: string }>("SELECT id FROM players");
    expect(rows.map((r) => r.id)).toEqual([seedIds.testPlayer]);
  });
});
