import { cellOf, type LatLng, offsetMeters, type WonderGift, type WondersView } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { raiseOwnDwelling } from "../army/houses";
import { chooseNation } from "../army/service";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { loadConfig } from "../config";
import { changeWallet } from "../economy/wallet";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { loadWonders } from "./wonders";

const uzhhorod: LatLng = { lat: 48.6208, lng: 22.2879 };
const kharkiv: LatLng = { lat: 49.9935, lng: 36.2304 };

describe.skipIf(!hasTestDatabase)("places of power (needs TEST_DATABASE_URL)", () => {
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

  const { wonders, metres, lairs } = loadWonders();
  const palanok = wonders.find((w) => w.id === "palanok") as (typeof wonders)[number];
  const at = { lat: palanok.at?.[0] ?? 0, lng: palanok.at?.[1] ?? 0 };
  let n = 0;
  const player = async (castle?: LatLng, nation = true) => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [
      `Мандрівник ${++n}`,
    ]);
    const id = rows[0]?.id as string;
    if (nation) await chooseNation(db.pool, id, "volnytsia");
    if (castle)
      await db.pool.query(
        `INSERT INTO castles (id, owner_id, faction, cell, cell_center, public_location, placed_at, accrued_at)
         SELECT gen_random_uuid(), $1, 'grove-wardens', $4, p, p, now(), now()
         FROM (SELECT ST_SetSRID(ST_MakePoint($3, $2), 4326) AS p) q`,
        [id, castle.lat, castle.lng, cellOf(castle)],
      );
    const cookies = { [SESSION_COOKIE]: await createSession(db.pool, id) };
    const call = async <T>(method: "GET" | "POST", url: string) => {
      const reply = await app.inject({ method, url, cookies });
      return { code: reply.statusCode, body: reply.json() as T & { error?: string } };
    };
    const list = async () => (await call<WondersView>("GET", "/wonders")).body;
    return { id, call, list };
  };
  const winLairs = (id: string, count: number) =>
    db.pool.query(
      `INSERT INTO field_battles (id, player_id, kind, target, side, army, sent, status, winner, state, scenario)
       SELECT gen_random_uuid(), $1, 'lair', 'x' || i, 'attacker', 'own', '{}', 'finished', 'attacker', '{}', ''
       FROM generate_series(1, $2::int) i`,
      [id, count],
    );

  it("give a house, already built, to whoever has come there, once", async () => {
    const { id, call, list } = await player(uzhhorod);
    const before = await list();
    expect(before.home).toBe("zakarpattia");
    expect(before.near).toEqual([]);
    expect(before.wonders.find((w) => w.id === "palanok")).toMatchObject({
      at,
      metres,
      gives: palanok.dwellings[0],
      taken: false,
      task: null,
    });
    expect((await call("POST", "/wonders/palanok")).body.error).toBe("location_required");
    await savePlayerCell(db.pool, id, uzhhorod, "gps");
    expect((await call("POST", "/wonders/palanok")).body.error).toBe("too_far");

    await savePlayerCell(db.pool, id, offsetMeters(at, metres * 0.8, 70), "gps");
    expect((await list()).near).toEqual(["palanok"]);
    const gift = (await call<WonderGift>("POST", "/wonders/palanok")).body;
    expect(gift).toMatchObject({ dwelling: palanok.dwellings[0], stands: true });
    expect(gift.army.dwellings.find((d) => d.id === gift.dwelling)).toMatchObject({ level: 1, archived: false });
    expect(gift.army.estate.taken).toBe(1);
    // The neighbours still raise the first own house for nothing.
    expect(gift.army.dwellings.find((d) => d.id === "kurin")?.cost).toEqual({});

    expect((await call("POST", "/wonders/palanok")).body.error).toBe("nobody_here");
    expect((await list()).wonders.find((w) => w.id === "palanok")).toMatchObject({ gives: null, taken: true });
  });

  it("put it into the archive when there is no place left", async () => {
    const { id, call } = await player();
    await changeWallet(db.pool, id, { gold: 90_000, wood: 900, ore: 900 }, { reason: "dev_grant" });
    for (const d of ["kurin", "strilets-yard", "steppe-stable"]) await raiseOwnDwelling(db.pool, id, d, 1);
    await db.pool.query(
      "INSERT INTO army_dwellings (player_id, dwelling, level, since) VALUES ($1, 'wolf-den', 1, '{}')",
      [id],
    );
    await savePlayerCell(db.pool, id, at, "gps");
    const gift = (await call<WonderGift>("POST", "/wonders/palanok")).body;
    expect(gift.stands).toBe(false);
    expect(gift.army.dwellings.find((d) => d.id === gift.dwelling)).toMatchObject({ level: 1, archived: true });
    expect(gift.army.estate).toMatchObject({ places: 4, taken: 4 });
  });

  it("ask nobody to go where it is dangerous: the same house is earned beside the own castle", async () => {
    const { id, call, list } = await player(kharkiv);
    const own = async () => (await list()).wonders.find((w) => w.id === "sharivka");
    expect(await own()).toMatchObject({ at: null, task: { won: 0, need: lairs } });
    expect((await call("POST", "/wonders/sharivka")).body.error).toBe("too_few");
    await winLairs(id, lairs);
    expect(await own()).toMatchObject({ task: { won: lairs, need: lairs } });
    expect((await call<WonderGift>("POST", "/wonders/sharivka")).body.stands).toBe(true);
    // It is not a second way to what others travel for, nor a present from another region.
    expect((await call("POST", "/wonders/baturyn")).body.error).toBe("too_far");
    expect((await list()).wonders.find((w) => w.id === "baturyn")?.task).toBeNull();
  });

  it("wait for whoever has not chosen a side, and know no other places", async () => {
    const { id, call } = await player(undefined, false);
    await savePlayerCell(db.pool, id, at, "gps");
    expect((await call("POST", "/wonders/palanok")).body.error).toBe("no_nation");
    expect((await call("POST", "/wonders/nowhere")).code).toBe(404);
  });

  it("leave no trace of when somebody was there", async () => {
    const { rows } = await db.pool.query<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'army_players' AND column_name LIKE 'wonder%'",
    );
    expect(rows.map((r) => r.column_name)).toEqual(["wonders"]);
  });
});
