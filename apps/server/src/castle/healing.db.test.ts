import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadContent } from "../content";
import { withTransaction } from "../db/pool";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { healingPerHour } from "./healing";
import { placeCastle } from "./service";

describe.skipIf(!hasTestDatabase)("healingPerHour (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });

  afterAll(async () => {
    await db?.drop();
  });

  const HOUR = 3_600_000;
  const NOW = Date.parse("2026-12-24T12:00:00Z");
  const base = () => loadContent().cards.healing.perHour;
  /** What the infirmary adds at `level`, read from content so the test follows content changes. */
  const infirmary = (level: number) =>
    loadContent().buildings.find((b) => b.id === "infirmary")?.levels[level - 1]?.healing ?? Number.NaN;

  let players = 0;
  const newPlayer = async () => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [
      `Лікування ${++players}`,
    ]);
    return rows[0]?.id ?? "";
  };
  /** A player with a fresh castle; castles are spread ~2 km apart so they never block each other. */
  const withCastle = async () => {
    const player = await newPlayer();
    const at = { lat: 50.4 + players * 0.02, lng: 30.5 };
    await savePlayerCell(db.pool, player, at, "gps");
    await placeCastle(db.pool, player, at, "grove-wardens");
    return player;
  };
  const setBuilding = (player: string, building: string, level: number) =>
    db.pool.query(
      `INSERT INTO castle_buildings (castle_id, building, level) SELECT id, $2, $3 FROM castles WHERE owner_id = $1
       ON CONFLICT (castle_id, building) DO UPDATE SET level = EXCLUDED.level`,
      [player, building, level],
    );
  const queueBuilding = (player: string, building: string, level: number, finishesAt: number) =>
    db.pool.query(
      `INSERT INTO castle_construction (castle_id, building, level, cost, started_at, finishes_at)
       SELECT id, $2, $3, '{}', $4, $5 FROM castles WHERE owner_id = $1`,
      [player, building, level, new Date(finishesAt - HOUR), new Date(finishesAt)],
    );
  const damage = (player: string, buildings: string[]) =>
    db.pool.query("UPDATE castles SET damaged = $2 WHERE owner_id = $1", [player, JSON.stringify(buildings)]);

  it("is the base rate from content for a player without a castle", async () => {
    const player = await newPlayer();
    expect(base()).toBeGreaterThan(0);
    expect(await healingPerHour(db.pool, player, NOW)).toBe(base());
  });

  it("is the base rate for a new castle without an infirmary", async () => {
    const player = await withCastle();
    expect(await healingPerHour(db.pool, player, NOW)).toBe(base());
  });

  it("adds the infirmary's own level, not the sum of its levels", async () => {
    expect(infirmary(2)).toBeGreaterThan(infirmary(1));
    const player = await withCastle();
    await setBuilding(player, "infirmary", 1);
    expect(await healingPerHour(db.pool, player, NOW)).toBe(base() + infirmary(1));
    await setBuilding(player, "infirmary", 2);
    expect(await healingPerHour(db.pool, player, NOW)).toBe(base() + infirmary(2));
  });

  it("counts an infirmary under construction from the moment it finishes, lazily", async () => {
    const player = await withCastle();
    await queueBuilding(player, "infirmary", 1, NOW);
    expect(await healingPerHour(db.pool, player, NOW - 1)).toBe(base());
    expect(await healingPerHour(db.pool, player, NOW)).toBe(base() + infirmary(1));
    expect(await healingPerHour(db.pool, player, NOW + HOUR)).toBe(base() + infirmary(1));
  });

  it("keeps the old level while an upgrade is still running", async () => {
    const player = await withCastle();
    await setBuilding(player, "infirmary", 1);
    await queueBuilding(player, "infirmary", 2, NOW);
    expect(await healingPerHour(db.pool, player, NOW - 1)).toBe(base() + infirmary(1));
    expect(await healingPerHour(db.pool, player, NOW)).toBe(base() + infirmary(2));
  });

  it("ignores an infirmary damaged in a siege, finished or just built", async () => {
    const built = await withCastle();
    await setBuilding(built, "infirmary", 2);
    await damage(built, ["infirmary"]);
    expect(await healingPerHour(db.pool, built, NOW)).toBe(base());

    const upgrading = await withCastle();
    await queueBuilding(upgrading, "infirmary", 1, NOW - HOUR);
    await damage(upgrading, ["infirmary"]);
    expect(await healingPerHour(db.pool, upgrading, NOW)).toBe(base());
  });

  it("is not affected by other damaged buildings, and heals again once repaired", async () => {
    const player = await withCastle();
    await setBuilding(player, "infirmary", 1);
    await setBuilding(player, "market", 1);
    await damage(player, ["market"]);
    expect(await healingPerHour(db.pool, player, NOW)).toBe(base() + infirmary(1));
    await damage(player, ["market", "infirmary"]);
    expect(await healingPerHour(db.pool, player, NOW)).toBe(base());
    await damage(player, []);
    expect(await healingPerHour(db.pool, player, NOW)).toBe(base() + infirmary(1));
  });

  it("reads only the player's own castle, also inside a transaction", async () => {
    const healer = await withCastle();
    await setBuilding(healer, "infirmary", 2);
    const neighbour = await withCastle();
    expect(await healingPerHour(db.pool, neighbour, NOW)).toBe(base());
    expect(await withTransaction(db.pool, (client) => healingPerHour(client, healer, NOW))).toBe(base() + infirmary(2));
  });
});
