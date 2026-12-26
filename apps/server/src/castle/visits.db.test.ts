import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { loadConfig } from "../config";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { getDecor, putDecor } from "./decor";
import { nameCastle, nameOf } from "./names";
import { castlesNear, placeCastle } from "./service";
import { getYard, leavePresent } from "./visits";

const noon = Date.parse("2027-06-01T09:00:00Z");
const hour = 3_600_000;

describe.skipIf(!hasTestDatabase)("guests in somebody's yard (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let lng = 32;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
    await app.ready();
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  const newPlayer = async (name: string) => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [name]);
    const id = rows[0]?.id as string;
    await db.pool.query("INSERT INTO army_players (player_id, nation) VALUES ($1, 'volnytsia')", [id]);
    return id;
  };
  const settle = async (id: string) => {
    lng += 0.05;
    const at = { lat: 50.45, lng };
    await savePlayerCell(db.pool, id, at, "gps");
    return (await placeCastle(db.pool, id, at, "grove-wardens")).id;
  };

  it("a guest sees houses and things, and nothing of stores or of the place", async () => {
    const owner = await newPlayer("Соломія");
    const guest = await newPlayer("Павло");
    const castle = await settle(owner);
    await putDecor(db.pool, owner, { thing: "hives", place: 1 }, noon);
    await db.pool.query(
      "INSERT INTO army_dwellings (player_id, dwelling, level, since) VALUES ($1, 'kurin', 2, '{}')",
      [owner],
    );
    const yard = await getYard(db.pool, guest, castle, noon);
    expect(yard).toEqual({
      id: castle,
      name: nameOf({ id: castle, name: null }),
      owner: "Соломія",
      nation: "volnytsia",
      mine: false,
      levels: { "town-hall": 1, masonry: 1, barracks: 1, kurin: 2 },
      places: [null, "hives", null, null, null, null],
      presents: [],
      greeted: false,
      siege: false,
      score: { own: 0, foe: 0 },
    });
    expect(await getYard(db.pool, owner, castle, noon)).toMatchObject({ mine: true, siege: false });
  });

  it("a castle is called as its owner wants, in words from the lists only", async () => {
    const owner = await newPlayer("Соломія");
    const guest = await newPlayer("Павло");
    await expect(nameCastle(db.pool, owner, "Вовче Гніздо")).rejects.toMatchObject({ code: "no_castle" });
    const castle = await settle(owner);
    const { rows } = await db.pool.query<{ lat: number; lng: number }>(
      "SELECT ST_Y(public_location) AS lat, ST_X(public_location) AS lng FROM castles WHERE id = $1",
      [castle],
    );
    const seen = async () => (await castlesNear(db.pool, guest, rows[0] as { lat: number; lng: number }, 100))[0]?.name;
    // It has had a name from the first day.
    expect(await seen()).toBe((await getYard(db.pool, guest, castle, noon)).name);
    await nameCastle(db.pool, owner, "Вовче Гніздо");
    expect(await seen()).toBe("Вовче Гніздо");
    expect((await getYard(db.pool, guest, castle, noon)).name).toBe("Вовче Гніздо");
    await expect(nameCastle(db.pool, owner, "Погане Слово")).rejects.toMatchObject({ code: "no_name" });
    expect(await seen()).toBe("Вовче Гніздо");
  });

  it("a present stands for a day, and one a day is enough", async () => {
    const owner = await newPlayer("Соломія");
    const [first, second] = [await newPlayer("Павло"), await newPlayer("Ярина")];
    const castle = await settle(owner);
    const home = await settle(second);
    expect(await leavePresent(db.pool, first, castle, "loaf", noon)).toMatchObject({
      presents: ["loaf"],
      greeted: true,
    });
    await expect(leavePresent(db.pool, first, castle, "apples", noon + hour)).rejects.toMatchObject({
      code: "already_greeted",
    });
    await expect(leavePresent(db.pool, owner, castle, "apples", noon)).rejects.toMatchObject({ code: "own_castle" });
    await expect(leavePresent(db.pool, second, castle, "sword", noon)).rejects.toMatchObject({ code: "no_thing" });
    await leavePresent(db.pool, second, castle, "pumpkin", noon + 2 * hour);

    const { guests } = await getDecor(db.pool, owner, noon + 3 * hour);
    expect(guests).toEqual([
      { name: "Ярина", present: "pumpkin", at: new Date(noon + 2 * hour).toISOString(), castle: home, stood: null },
      { name: "Павло", present: "loaf", at: new Date(noon).toISOString(), castle: null, stood: null },
    ]);
    // Tomorrow the same guest may come again; the old present is gone by then.
    const morning = noon + 25 * hour;
    expect(await getYard(db.pool, first, castle, morning)).toMatchObject({ greeted: false, presents: ["pumpkin"] });
    expect((await leavePresent(db.pool, first, castle, "apples", morning)).presents).toEqual(["apples", "pumpkin"]);
  });

  it("the way over HTTP: only for players, only to a castle that stands", async () => {
    const owner = await newPlayer("Соломія");
    const guest = await newPlayer("Павло");
    const castle = await settle(owner);
    const cookies = { [SESSION_COOKIE]: await createSession(db.pool, guest) };
    expect((await app.inject({ url: `/castles/${castle}/yard` })).statusCode).toBe(401);
    expect((await app.inject({ url: `/castles/${castle}/yard`, cookies })).json()).toMatchObject({ owner: "Соломія" });
    // Whoever has got the link learns who is calling, and nothing else, before they have a name.
    const host = await app.inject({ url: `/castles/${castle}/host` });
    expect(host.json()).toEqual({ owner: "Соломія", name: expect.any(String) });
    expect((await app.inject({ url: "/castles/x/host" })).statusCode).toBe(404);
    const nowhere = "/castles/00000000-0000-4000-8000-000000000000/yard";
    expect((await app.inject({ url: nowhere, cookies })).statusCode).toBe(404);
    expect((await app.inject({ url: "/castles/x/yard", cookies })).statusCode).toBe(404);
    const leave = (present: unknown) =>
      app.inject({ method: "POST", url: `/castles/${castle}/presents`, cookies, payload: { present } });
    expect((await leave(7)).statusCode).toBe(400);
    expect((await leave("loaf")).json()).toMatchObject({ greeted: true });
    expect((await leave("loaf")).statusCode).toBe(409);
  });
});
