import type { ArmyView, DwellingView } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { loadConfig } from "../config";
import { changeWallet, getBalances } from "../economy/wallet";
import { loadFieldContent } from "../field/content";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { makeBlueprint, moveHouse, raiseOwnDwelling, takeFighters } from "./houses";
import { chooseNation, getArmy } from "./service";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe.skipIf(!hasTestDatabase)("houses of fighters: finds, places and the archive", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
    await app.ready();
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  const { troops, estate } = loadFieldContent();
  const full = (troop: string) => (troops[troop]?.count ?? 0) * estate.squads;
  let n = 0;
  const player = async (army?: Record<string, number>) => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [
      `Зодчий ${++n}`,
    ]);
    const id = rows[0]?.id as string;
    await changeWallet(
      db.pool,
      id,
      { gold: 100_000, wood: 900, ore: 900, crystal: 90, gems: 90, mercury: 90, sulfur: 90 },
      { reason: "dev_grant" },
    );
    await chooseNation(db.pool, id, "volnytsia");
    if (army) await db.pool.query("UPDATE army_players SET army = $2 WHERE player_id = $1", [id, JSON.stringify(army)]);
    const cookies = { [SESSION_COOKIE]: await createSession(db.pool, id) };
    const call = async <T>(method: "GET" | "PUT" | "POST", url: string, payload?: object) => {
      const reply = await app.inject({ method, url, cookies, ...(payload ? { payload } : {}) });
      return { code: reply.statusCode, body: reply.json() as T & { error?: string } };
    };
    return { id, call };
  };
  const learn = (id: string, cards: string[]) =>
    db.pool.query("UPDATE army_players SET cards = $2 WHERE player_id = $1", [id, JSON.stringify(cards)]);
  const hall = async (id: string, level: number) => {
    await db.pool.query(
      `WITH c AS (
         INSERT INTO castles (id, owner_id, faction, cell, cell_center, public_location, placed_at, accrued_at)
         SELECT gen_random_uuid(), $1, 'grove-wardens', 'x', p, p, now(), now()
         FROM (SELECT ST_SetSRID(ST_MakePoint(24, 50), 4326) AS p) q RETURNING id)
       INSERT INTO castle_buildings (castle_id, building, level) SELECT id, 'town-hall', $2 FROM c`,
      [id, level],
    );
  };
  const of = (army: ArmyView, id: string) => army.dwellings.find((d) => d.id === id) as DwellingView;

  it("turns a full squad of a find into the blueprint of its house, and the house gives them ever after", async () => {
    const { id, call } = await player({ wolf: full("wolf") + 5, kozak: 10 });
    const before = (await call<ArmyView>("GET", "/army")).body;
    expect(of(before, "wolf-den")).toBeUndefined();
    expect(before.estate).toMatchObject({ places: 4, taken: 0, next: { level: 2, places: 8 } });
    expect(before.estate.offers).toEqual([
      { troop: "wolf", dwelling: "wolf-den", from: 1, have: full("wolf") + 5, need: full("wolf") },
    ]);

    const made = await call<{ dwelling: string; army: ArmyView }>("POST", "/army/blueprints", { troop: "wolf" });
    expect(made).toMatchObject({ code: 200, body: { dwelling: "wolf-den" } });
    expect(made.body.army.army).toEqual({ wolf: 5, kozak: 10 });
    expect(made.body.army.estate.offers).toEqual([]);
    expect(of(made.body.army, "wolf-den")).toMatchObject({ level: 0, open: true, archived: false });
    // The house of a find is not the present that neighbours give.
    expect(of(made.body.army, "wolf-den").cost?.gold).toBeGreaterThan(0);

    const gold = (await getBalances(db.pool, id)).gold ?? 0;
    const built = await call<ArmyView>("POST", "/army/dwellings/wolf-den/raise", { level: 1 });
    expect(of(built.body, "wolf-den").level).toBe(1);
    expect((await getBalances(db.pool, id)).gold).toBeLessThan(gold);
    expect(built.body.estate.taken).toBe(1);
    const taken = await takeFighters(db.pool, id, "wolf-den", Date.now() + DAY);
    expect(taken.taken.wolf).toBeGreaterThan(0);
    // The first house of the own nation is still raised for nothing.
    expect(of(taken.army, "kurin").cost).toEqual({});
  });

  it("wants all of them, once, and nobody from a battle or from another player", async () => {
    const { id, call } = await player({ wolf: full("wolf") * 2, bear: 1 });
    expect((await call("POST", "/army/blueprints", { troop: "bear" })).body.error).toBe("too_few");
    expect((await call("POST", "/army/blueprints", { troop: "dragon" })).body.error).toBe("known");
    expect((await call("POST", "/army/blueprints", { troop: "kozak" })).body.error).toBe("known");
    const twice = await Promise.allSettled([1, 2].map(() => makeBlueprint(db.pool, id, "wolf")));
    expect(twice.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await getArmy(db.pool, id)).army).toEqual({ wolf: full("wolf"), bear: 1 });
    expect((await call("POST", "/army/dwellings/bear-den/raise", { level: 1 })).body.error).toBe("unknown_dwelling");
  });

  it("builds only while there are places, and gives more of them with the town hall", async () => {
    const { id } = await player();
    const found = ["wolf-den", "bear-den", "rookery", "rat-hole", "bat-belfry"];
    await learn(id, found);
    for (const d of found.slice(0, 4)) await raiseOwnDwelling(db.pool, id, d, 1);
    await expect(raiseOwnDwelling(db.pool, id, "bat-belfry", 1)).rejects.toMatchObject({ code: "no_place" });
    // What stands can grow all the same.
    await raiseOwnDwelling(db.pool, id, "wolf-den", 2);
    await hall(id, 2);
    const army = await raiseOwnDwelling(db.pool, id, "bat-belfry", 1);
    expect(army.estate).toMatchObject({ places: 8, taken: 5, next: { level: 3, places: 12 } });
  });

  it("keeps a house in the archive with its level and its fighters, but nobody new comes there", async () => {
    const { id, call } = await player({});
    await learn(id, ["wolf-den"]);
    const now = Date.now();
    await raiseOwnDwelling(db.pool, id, "wolf-den", 1, now);
    await raiseOwnDwelling(db.pool, id, "wolf-den", 2, now);
    const ready = (army: ArmyView) => of(army, "wolf-den").stock.map((s) => s.ready);
    const waiting = ready(await getArmy(db.pool, id, now + DAY));
    expect(waiting[0]).toBeGreaterThan(0);

    const away = await moveHouse(db.pool, id, "wolf-den", { stands: false }, now + DAY);
    expect(of(away, "wolf-den")).toMatchObject({ level: 2, archived: true });
    expect(ready(away).every((r) => r === 0)).toBe(true);
    expect(away.estate.taken).toBe(0);
    await expect(takeFighters(db.pool, id, "wolf-den", now + 9 * DAY)).rejects.toMatchObject({ code: "archived" });
    expect((await call("POST", "/army/dwellings/wolf-den/raise", { level: 3 })).body.error).toBe("archived");

    const back = await moveHouse(db.pool, id, "wolf-den", { stands: true }, now + 30 * DAY);
    expect(ready(back)).toEqual(waiting);
    // Moving it to where it is already changes nothing.
    expect(ready(await moveHouse(db.pool, id, "wolf-den", { stands: true }, now + 30 * DAY))).toEqual(waiting);
  });

  it("swaps two houses at once when all places are taken", async () => {
    const { id, call } = await player();
    const found = ["wolf-den", "bear-den", "rookery", "rat-hole", "bat-belfry"];
    await learn(id, found);
    for (const d of found.slice(0, 4)) await raiseOwnDwelling(db.pool, id, d, 1);
    await moveHouse(db.pool, id, "wolf-den", { stands: false });
    await raiseOwnDwelling(db.pool, id, "bat-belfry", 1);
    const url = "/army/dwellings/wolf-den/place";
    expect((await call("PUT", url, { stands: true })).body.error).toBe("no_place");
    const swapped = await call<ArmyView>("PUT", url, { stands: true, instead: "rat-hole" });
    expect(swapped.code).toBe(200);
    expect(swapped.body.dwellings.filter((d) => d.archived).map((d) => d.id)).toEqual(["rat-hole"]);
    expect(swapped.body.estate.taken).toBe(4);
    expect((await call("PUT", "/army/dwellings/kurin/place", { stands: true })).body.error).toBe("not_built");
    expect((await call("PUT", url, {})).code).toBe(400);
  });

  it("shows other forms with the levels, and the master comes to a grown house, one at a time", async () => {
    const { id } = await player({});
    const now = Date.now();
    await raiseOwnDwelling(db.pool, id, "kurin", 1, now);
    const small = of(await getArmy(db.pool, id, now), "kurin");
    expect(small.stock.at(-1)).toMatchObject({ troop: "mamai", ready: 0 });
    await raiseOwnDwelling(db.pool, id, "kurin", 2, now);
    await raiseOwnDwelling(db.pool, id, "kurin", 3, now);
    const { taken, army } = await takeFighters(db.pool, id, "kurin", now);
    expect(taken.mamai).toBe(1);
    expect(of(army, "kurin").stock.at(-1)).toMatchObject({ troop: "mamai", ready: 0 });
    expect((await takeFighters(db.pool, id, "kurin", now + DAY)).taken.mamai).toBeUndefined();
  });
});
