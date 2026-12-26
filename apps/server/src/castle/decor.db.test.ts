import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { loadConfig } from "../config";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { loadFindRules } from "../world/finds";
import { countStamps, getDecor, loadDecorRules, putDecor } from "./decor";
import { placeCastle } from "./service";

const summer = Date.parse("2027-06-01T12:00:00Z");
const christmas = Date.parse("2026-12-24T23:30:00Z");

describe.skipIf(!hasTestDatabase)("things on the common of a castle town (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let lng = 31;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
    await app.ready();
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  const newPlayer = async (castle = true) => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ('Господар') RETURNING id");
    const id = rows[0]?.id as string;
    lng += 0.05;
    const at = { lat: 50.45, lng };
    await savePlayerCell(db.pool, id, at, "gps");
    const town = castle ? (await placeCastle(db.pool, id, at, "grove-wardens")).id : "";
    return { id, town };
  };
  const earned = async (id: string, now = summer) =>
    Object.entries((await getDecor(db.pool, id, now)).things).flatMap(([thing, p]) => (p.have >= p.of ? [thing] : []));

  it("a new castle has its first thing, and it stands where it is put", async () => {
    const { id } = await newPlayer();
    expect(await earned(id)).toEqual(["hives"]);
    expect((await putDecor(db.pool, id, { thing: "hives", place: 2 }, summer)).places[2]).toBe("hives");
    const { places } = await putDecor(db.pool, id, { thing: "hives", place: 5 }, summer);
    expect(places).toEqual([null, null, null, null, null, "hives"]);
    expect((await getDecor(db.pool, id, summer)).places).toEqual(places);
    expect((await putDecor(db.pool, id, { thing: "hives", place: null }, summer)).places[5]).toBeNull();
  });

  it("hears from the device how many stamps there are, and forgets none of them", async () => {
    const { id } = await newPlayer();
    expect((await countStamps(db.pool, id, 7)).things.waymark).toEqual({ have: 7, of: 10 });
    expect((await countStamps(db.pool, id, 2)).things.waymark).toEqual({ have: 7, of: 10 });
    await countStamps(db.pool, id, 14);
    expect(await earned(id)).toContain("waymark");
  });

  it("two different guests earn the swing, by a present or by a friendly battle", async () => {
    const { id, town } = await newPlayer();
    const [mavka, chugaister] = [(await newPlayer(false)).id, (await newPlayer(false)).id];
    const visit = (guest: string, day: string) =>
      db.pool.query(
        "INSERT INTO castle_visits (castle_id, guest_id, day, present, created_at) VALUES ($1, $2, $3, 'loaf', now())",
        [town, guest, day],
      );
    await visit(mavka, "2027-05-30");
    await visit(mavka, "2027-05-31");
    expect((await getDecor(db.pool, id, summer)).things.swing).toEqual({ have: 1, of: 2 });
    // The yard is told whole after every change: its owner still sees who has been there.
    const { guests } = await getDecor(db.pool, id, Date.now());
    expect(guests).toHaveLength(2);
    expect((await putDecor(db.pool, id, { thing: "hives", place: 1 }, Date.now())).guests).toEqual(guests);
    const duel = (status: string) =>
      db.pool.query(
        `INSERT INTO field_battles (id, player_id, kind, scenario, side, army, state, status, winner, target)
         VALUES ($1, $2, 'duel', '{}', 'attacker', 'own', '{}', $3, 'defender', $4)`,
        [randomUUID(), chugaister, status, town],
      );
    await duel("active");
    expect(await earned(id)).not.toContain("swing");
    await duel("finished");
    expect(await earned(id)).toContain("swing");
  });

  it("deeds earn the rest: wolves, a night, a castle taken, a full shelf", async () => {
    const { id, town } = await newPlayer();
    await db.pool.query("INSERT INTO army_players (player_id, nation, bestiary) VALUES ($1, 'volnytsia', $2)", [
      id,
      JSON.stringify({ wolf: { felled: 40, won: 0 } }),
    ]);
    await expect(putDecor(db.pool, id, { thing: "skull", place: 0 }, summer)).rejects.toMatchObject({
      code: "not_earned",
    });
    await db.pool.query("UPDATE army_players SET bestiary = $2 WHERE player_id = $1", [
      id,
      JSON.stringify({ wolf: { felled: 80, won: 1 } }),
    ]);
    expect((await putDecor(db.pool, id, { thing: "skull", place: 0 }, summer)).places[0]).toBe("skull");

    const night = (date: string, held: number) =>
      db.pool.query(
        `INSERT INTO castle_nights (castle_id, night, horde, wave, held, result, seed)
         VALUES ($1, $2, 'wolves', 0, $3, '{}', 1)`,
        [town, date, held],
      );
    await night("2027-05-30", 0);
    expect(await earned(id)).not.toContain("banner");
    await night("2027-05-31", 1);
    const siege = (winner: string) =>
      db.pool.query(
        `INSERT INTO field_battles (id, player_id, kind, scenario, side, army, state, status, winner)
         VALUES ($1, $2, 'siege', '{}', 'attacker', 'own', '{}', 'finished', $3)`,
        [randomUUID(), id, winner],
      );
    await siege("defender");
    expect(await earned(id)).not.toContain("cannon");
    await siege("attacker");
    const shelf = loadFindRules().shelves.find((s) => s.id === "home");
    for (const find of shelf?.finds ?? []) {
      expect(await earned(id)).not.toContain("stork");
      await db.pool.query("INSERT INTO player_finds (player_id, find) VALUES ($1, $2)", [id, find.id]);
    }
    expect((await earned(id)).sort()).toEqual(["banner", "cannon", "hives", "skull", "stork"]);
  });

  it("the star comes with the carols and waits for the next winter on its place", async () => {
    const { id } = await newPlayer();
    // Already the 25th in Kyiv.
    expect((await putDecor(db.pool, id, { thing: "star", place: 1 }, christmas)).places[1]).toBe("star");
    expect((await getDecor(db.pool, id, summer)).places[1]).toBeNull();
    expect((await getDecor(db.pool, id, christmas + 365 * 86_400_000)).places[1]).toBe("star");
  });

  it("answers over HTTP, and says no in words", async () => {
    const call = async (id: string, method: "GET" | "PUT", payload?: object) =>
      app.inject({
        method,
        url: "/castle/decor",
        payload,
        cookies: { [SESSION_COOKIE]: await createSession(db.pool, id) },
      });
    const { id } = await newPlayer();
    const view = (await call(id, "GET")).json();
    expect(view.places).toHaveLength(loadDecorRules().places);
    expect((await call(id, "PUT", { thing: "hives", place: 0 })).json().places[0]).toBe("hives");
    expect((await call(id, "PUT", { thing: "samovar", place: 0 })).statusCode).toBe(404);
    expect((await call(id, "PUT", { thing: "hives", place: loadDecorRules().places })).statusCode).toBe(404);
    expect((await call(id, "PUT", { thing: "hives" })).statusCode).toBe(400);
    const refused = await call(id, "PUT", { thing: "cannon", place: 0 });
    expect([refused.statusCode, refused.json().error]).toEqual([409, "not_earned"]);
    const { id: nobody } = await newPlayer(false);
    expect((await call(nobody, "GET")).json().error).toBe("no_castle");
    expect((await app.inject({ method: "GET", url: "/castle/decor" })).statusCode).toBe(401);
  });
});
