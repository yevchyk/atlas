import { cellOf, cellSteps, distanceMeters, offsetMeters } from "@atlas/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { currentPeriod, getObjectsAround } from "./generation";
import { clearObject, getLair } from "./lairs";
import { getNearby, withAlways } from "./nearby";
import { loadNearbyConfig } from "./nearby-config";

describe("withAlways", () => {
  const list = ["mill", "mill", "chest", "mill", "lair", "lair"].map((kind, i) => ({ kind, i }));

  it("keeps the nearest of every kind that is asked for", () => {
    const chosen = withAlways(list, 4, ["lair", "chest"]);
    expect(chosen.map((o) => o.i)).toEqual([0, 1, 2, 4]);
  });

  it("changes nothing when everything is there, or when there is nothing to add", () => {
    expect(withAlways(list, 5, ["lair"]).map((o) => o.i)).toEqual([0, 1, 2, 3, 4]);
    expect(withAlways(list, 2, ["castle"]).map((o) => o.i)).toEqual([0, 1]);
  });
});

describe.skipIf(!hasTestDatabase)("the first lair of a player (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  const players: string[] = [];
  const { novice } = loadNearbyConfig();
  const day = 24 * 3_600_000;
  const now = Date.now();
  /** Somewhere the world itself has not put a small lair close by, today or tomorrow. */
  let home = { lat: 50.62, lng: 26.25 };
  const own = async (id: string, at = home, when = now) =>
    (await getNearby(db.pool, id, at, when)).objects.filter((o) => /-n[0-9a-z]+$/.test(o.id));

  beforeAll(async () => {
    db = await createTestDatabase();
    for (const name of ["new", "neighbour"]) {
      const { rows } = await db.pool.query<{ id: string }>(
        "INSERT INTO players (email, password_hash, name) VALUES ($1, 'x', $2) RETURNING id",
        [`${name}@test.dev`, name],
      );
      players.push(rows[0]?.id as string);
    }
    for (let i = 0; i < 12; i++) {
      const at = offsetMeters(home, i * 900, 90);
      const days = await Promise.all(
        [now, now + day].map((when) => getObjectsAround(db.pool, at, 700, currentPeriod(when))),
      );
      const close = days.flatMap((d) => d.objects).filter((o) => o.distance <= novice.maxMeters);
      if (close.some((o) => o.kind === "lair" && o.level === novice.level)) continue;
      home = at;
      break;
    }
  }, 60_000);
  afterAll(async () => {
    await db?.drop();
  });

  it("stands a short walk away and can be fought like any other", async () => {
    const [lair, ...more] = await own(players[0] as string);
    expect(more).toEqual([]);
    expect(lair).toMatchObject({ kind: "lair", level: novice.level });
    const metres = distanceMeters(home, lair as { lat: number; lng: number });
    expect(metres).toBeGreaterThanOrEqual(novice.minMeters);
    expect(metres).toBeLessThanOrEqual(novice.maxMeters);
    expect(cellSteps(cellOf(home), cellOf(lair as { lat: number; lng: number }))).toBeGreaterThan(0);
    expect(await getLair(db.pool, lair?.id as string)).toMatchObject({ level: 1, cleared: false });
  });

  it("is the same one however often and from wherever the player looks", async () => {
    const [first] = await own(players[0] as string);
    const [again] = await own(players[0] as string, offsetMeters(home, 700, 10));
    expect(again?.id).toBe(first?.id);
  });

  it("is seen by nobody else", async () => {
    const [mine] = await own(players[0] as string);
    const { objects } = await getObjectsAround(db.pool, home, 900, currentPeriod(now));
    expect(objects.map((o) => o.id)).not.toContain(mine?.id);
    const [theirs] = await own(players[1] as string);
    expect(theirs?.id).not.toBe(mine?.id);
  });

  it("does not come back on the same day, and comes no more after a victory", async () => {
    const id = players[0] as string;
    const [lair] = await own(id);
    await clearObject(db.pool, lair?.id as string, id);
    expect(await own(id)).toEqual([]);
    // Lost interest, not won: tomorrow there is another one.
    expect(await own(id, home, now + day)).toHaveLength(1);
    await db.pool.query(
      `INSERT INTO field_battles (id, player_id, kind, target, scenario, side, army, sent, state, status, winner)
       VALUES (gen_random_uuid(), $1, 'lair', $2, 'lair', 'attacker', 'own', '{}', '{}', 'finished', 'attacker')`,
      [id, lair?.id],
    );
    expect(await own(id, home, now + 2 * day)).toEqual([]);
  });

  it("has a beast of the day in every district, the same for everybody, until somebody beats it", async () => {
    const beastOf = async (id: string, at = home, when = now) =>
      (await getNearby(db.pool, id, at, when)).objects.filter((o) => o.beast);
    const [one, two] = players as [string, string];
    const [beast, ...more] = await beastOf(one);
    expect(more).toEqual([]);
    expect(beast?.face).toBeTruthy();
    expect(beast?.name).toBeTruthy();
    expect((await beastOf(two, offsetMeters(home, 120, 0)))[0]?.id).toBe(beast?.id);
    expect((await beastOf(two, offsetMeters(home, 9000, 0)))[0]?.id).not.toBe(beast?.id);
    // Tomorrow it is somewhere else, or somebody else.
    expect((await beastOf(two, home, now + day))[0]?.id).not.toBe(beast?.id);
    await clearObject(db.pool, beast?.id as string, one);
    expect(await beastOf(two)).toEqual([]);
  }, 30_000);
});
