import { randomUUID } from "node:crypto";
import type { FortView, NightPlan, NightReplay, NightView } from "@atlas/battle/field";
import { playField, startScenario, strengthLeft } from "@atlas/battle/field";
import { type ArmyView, cellOf, type FortPiece, lastNight, type NoteView } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { chooseNation } from "../army/service";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { setDevClockOffset } from "../clock";
import { loadConfig } from "../config";
import { changeWallet, getBalances } from "../economy/wallet";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { drawnTiles, drawTown } from "../test/tiles";
import { loadFieldContent } from "./content";
import { claimNight, getNight, morningRound } from "./night";
import { contextOf } from "./start";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const at = { lat: 50.62, lng: 26.25 };

describe.skipIf(!hasTestDatabase)("the night horde", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  const tiles = drawnTiles(drawTown(at.lat, at.lng));
  const rules = loadFieldContent().night;
  /** An hour after the horde has come. */
  const dawn = lastNight(Date.now(), rules).strikesAt + DAY + HOUR;
  let count = 0;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool, tiles });
    await app.ready();
  });
  afterEach(() => setDevClockOffset(0));
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  const lord = async ({ gold = 0, castle = true } = {}) => {
    count += 1;
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [
      `Господар ${count}`,
    ]);
    const id = rows[0]?.id as string;
    await chooseNation(db.pool, id, "volnytsia");
    if (gold) await changeWallet(db.pool, id, { gold, wood: 200, ore: 200 }, { reason: "dev_grant" });
    await savePlayerCell(db.pool, id, at, "gps");
    if (castle) {
      await db.pool.query(
        `INSERT INTO castles (id, owner_id, faction, cell, cell_center, public_location, placed_at, accrued_at, stored)
         SELECT gen_random_uuid(), $1, 'iron-guild', $4, p, p, now() - interval '2 days', now(), '{}'
         FROM (SELECT ST_SetSRID(ST_MakePoint($3, $2), 4326) AS p) q`,
        [id, at.lat, at.lng, cellOf(at)],
      );
    }
    const cookies = { [SESSION_COOKIE]: await createSession(db.pool, id) };
    const call = async <T>(method: "GET" | "POST" | "PUT", url: string, payload?: object) => {
      const reply = await app.inject({ method, url, cookies, ...(payload ? { payload } : {}) });
      return { code: reply.statusCode, body: reply.json() as T };
    };
    return { id, call };
  };

  it("lets those without a castle sleep, and a castle built after the horde has passed", async () => {
    const guest = await lord({ castle: false });
    expect(await getNight(db.pool, tiles, guest.id, { now: dawn })).toEqual({ last: null });
    const fresh = await lord();
    await db.pool.query("UPDATE castles SET placed_at = $2 WHERE owner_id = $1", [fresh.id, new Date(dawn)]);
    expect(await getNight(db.pool, tiles, fresh.id, { now: dawn })).toEqual({ last: null });
  });

  it("comes once a night, and the townsfolk alone hold the first one", async () => {
    const owner = await lord();
    const first = await getNight(db.pool, tiles, owner.id, { now: dawn });
    expect(first.last).toMatchObject({ won: true, held: 1, best: 1, seen: false, replay: true });
    expect(await getNight(db.pool, tiles, owner.id, { now: dawn + HOUR })).toEqual(first);
    const { rows } = await db.pool.query(
      "SELECT 1 FROM castle_nights n JOIN castles c ON c.id = n.castle_id AND c.owner_id = $1",
      [owner.id],
    );
    expect(rows).toHaveLength(1);
  });

  it("pays for a held night once, and grows with every one", async () => {
    const owner = await lord();
    const { last } = await getNight(db.pool, tiles, owner.id, { now: dawn });
    await claimNight(db.pool, owner.id);
    const after = await claimNight(db.pool, owner.id);
    expect(after.last?.seen).toBe(true);
    const purse = await getBalances(db.pool, owner.id);
    expect(purse.gold).toBe(last?.loot.gold);

    const second = await getNight(db.pool, tiles, owner.id, { now: dawn + DAY });
    expect(second.last?.date).not.toBe(last?.date);
    expect(second.last?.seen).toBe(false);
    const { rows } = await db.pool.query<{ wave: number; kept: boolean }>(
      `SELECT n.wave, n.scenario IS NOT NULL AS kept FROM castle_nights n JOIN castles c ON c.id = n.castle_id
       WHERE c.owner_id = $1 ORDER BY night`,
      [owner.id],
    );
    // Only the latest night can be watched again.
    expect(rows).toEqual([
      { wave: 0, kept: false },
      { wave: 1, kept: true },
    ]);
  });

  it("breaks the fort when it gets in, and comes back weaker; nobody dies and nothing is taken", async () => {
    const owner = await lord({ gold: 5_000 });
    const pieces: FortPiece[] = [{ kind: "archer-tower", x: 4, y: 4 }];
    await owner.call("PUT", "/field/fort", { pieces, garrison: [{ troop: "kozak", count: 5 }], doctrine: "defensive" });
    const [army, purse] = [await owner.call<ArmyView>("GET", "/army"), await getBalances(db.pool, owner.id)];
    // Many nights in a row: such a horde is too much for a lone tower.
    await db.pool.query(
      `INSERT INTO castle_nights (castle_id, night, horde, wave, held, result, seed)
       SELECT id, $2, 'wolves', 22, 23, '{}', 1 FROM castles WHERE owner_id = $1`,
      [owner.id, lastNight(dawn - DAY, rules).date],
    );
    const { last } = await getNight(db.pool, tiles, owner.id, { now: dawn });
    expect(last).toMatchObject({ won: false, held: 0, best: 23, loot: {}, joined: {} });
    await claimNight(db.pool, owner.id);
    expect((await owner.call<ArmyView>("GET", "/army")).body.army).toEqual(army.body.army);
    expect(await getBalances(db.pool, owner.id)).toEqual(purse);

    setDevClockOffset(dawn - Date.now());
    const { code, body } = await owner.call<{ plan: NightPlan }>("GET", "/field/night/plan");
    expect(code).toBe(200);
    // Half of the steps is kept.
    expect(body.plan.worth).toBeLessThan((last?.worth ?? 0) * 0.7);
    expect(body.plan.held).toBe(0);
  });

  it("rehearses the night: walls that cannot hold are told so in the evening", async () => {
    const owner = await lord({ gold: 5_000 });
    setDevClockOffset(dawn - Date.now());
    const plan = async () => (await owner.call<{ plan: NightPlan }>("GET", "/field/night/plan")).body.plan;
    const calm = await plan();
    expect(calm.odds.tries).toBe(rules.rehearsals);
    expect(calm.odds.held).toBeLessThanOrEqual(calm.odds.tries);
    await db.pool.query(
      `INSERT INTO castle_nights (castle_id, night, horde, wave, held, result, seed)
       SELECT id, $2, 'wolves', 22, 23, '{}', 1 FROM castles WHERE owner_id = $1
       ON CONFLICT (castle_id, night) DO UPDATE SET wave = 22, held = 23`,
      [owner.id, lastNight(dawn, rules).date],
    );
    expect(await plan()).toMatchObject({ odds: { held: 0, tries: rules.rehearsals } });
    // The same walls and the same horde: the same word.
    expect((await plan()).odds.held).toBe(0);
  });

  it("tells in the evening who comes, and the same horde comes at night", async () => {
    const owner = await lord();
    setDevClockOffset(dawn - Date.now());
    const { body } = await owner.call<{ plan: NightPlan }>("GET", "/field/night/plan");
    expect(body.plan.horde.squads.length).toBeGreaterThan(1);
    expect(body.plan.horde.way.length).toBeGreaterThan(5);
    expect(body.plan.held).toBe(1);
    expect(Date.parse(body.plan.strikesAt)).toBeGreaterThan(dawn);
    setDevClockOffset(dawn + DAY - Date.now());
    const morning = await owner.call<{ night: NightView }>("GET", "/field/night");
    expect(morning.body.night.last).toMatchObject({ horde: body.plan.horde.name, worth: body.plan.worth });
  });

  it("calls the named squads who are at home to the walls, and the best of them is a battle wiser", async () => {
    const owner = await lord();
    const band = (name: string, battle: string | null) =>
      db.pool.query(
        `INSERT INTO army_bands (id, player_id, troop, name, fighters, battles, battle_id)
         VALUES ($1, $2, 'kozak', $3, 40, 2, $4)`,
        [randomUUID(), owner.id, name, battle],
      );
    const story = async () =>
      (
        await db.pool.query(
          "SELECT name, fighters, battles, kills, scars FROM army_bands WHERE player_id = $1 ORDER BY name",
          [owner.id],
        )
      ).rows;
    setDevClockOffset(dawn - Date.now());
    const alone = (await owner.call<{ plan: NightPlan }>("GET", "/field/night/plan")).body.plan;
    await band("Кожна п'ята", null);
    await band("У поході", randomUUID());
    const { fort } = (await owner.call<{ fort: FortView }>("GET", "/field/fort")).body;
    expect(fort.bands.map((b) => [b.band.name, b.count])).toEqual([["Кожна п'ята", 40]]);
    const together = (await owner.call<{ plan: NightPlan }>("GET", "/field/night/plan")).body.plan;
    expect(together.own).toBeGreaterThan(alone.own);

    const { last } = await getNight(db.pool, tiles, owner.id, { now: dawn + DAY });
    expect(last?.star).toMatchObject({ what: "wiser", name: "Кожна п'ята", troop: "kozak", rank: 1 });
    const after = [
      { name: "Кожна п'ята", fighters: 40, battles: 3, kills: last?.star?.kills, scars: 0 },
      { name: "У поході", fighters: 40, battles: 2, kills: 0, scars: 0 },
    ];
    expect(await story()).toEqual(after);
    await getNight(db.pool, tiles, owner.id, { now: dawn + DAY + HOUR });
    expect(await story()).toEqual(after);
  });

  it("can be watched again and ends the same way", async () => {
    const owner = await lord();
    const { last } = await getNight(db.pool, tiles, owner.id, { now: dawn });
    const { code, body } = await owner.call<NightReplay>("GET", "/field/night/replay");
    expect(code).toBe(200);
    const context = await contextOf(db.pool);
    const { battle, grid } = startScenario(body.map, body.scenario, context, "again", body.seed);
    while (battle.phase !== "over") playField(battle, grid, context, 1, ["attacker", "defender"]);
    expect(battle.winner !== "attacker").toBe(last?.won);
    expect(Math.round(strengthLeft(battle, "defender") / 10)).toBe(last?.own);
  });

  it("goes round in the morning, tells everybody once and leaves alone those who are long gone", async () => {
    const [here, gone] = [await lord(), await lord()];
    await db.pool.query("UPDATE player_location SET updated_at = now() - interval '9 days' WHERE player_id = $1", [
      gone.id,
    ]);
    const morning = lastNight(dawn, rules).tellsAt + HOUR;
    expect(await morningRound(db.pool, tiles, () => undefined, lastNight(dawn, rules).tellsAt - HOUR)).toBe(0);
    await morningRound(db.pool, tiles, () => undefined, morning);
    await morningRound(db.pool, tiles, () => undefined, morning + HOUR);
    const notes = async (who: typeof here) => (await who.call<{ notes: NoteView[] }>("GET", "/notes")).body.notes;
    expect(await notes(here)).toMatchObject([{ kind: "night", ref: "night", title: "Замок вистояв!" }]);
    expect(await notes(gone)).toEqual([]);
  });
});
