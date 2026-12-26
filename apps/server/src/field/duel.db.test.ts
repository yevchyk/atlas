import type { DuelPreview, FieldBattleReply, FieldBattleSummary, FieldStageReply } from "@atlas/battle/field";
import { cellOf, type DecorView, type LatLng, type NoteView, type PlayerNation, type YardView } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { listLeaders } from "../army/leaders";
import { chooseNation, getArmy } from "../army/service";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { loadConfig } from "../config";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { goldBesideLevels } from "../test/gold";
import { drawnTiles, drawTown } from "../test/tiles";
import { loadFieldContent } from "./content";
import { type FieldBattleRow, lookAtFieldBattle } from "./service";

const HOUR = 3_600_000;

describe.skipIf(!hasTestDatabase)("friendly battles beside a neighbour's town hall", () => {
  let db: TestDatabase;
  let app: FastifyInstance;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool, tiles: drawnTiles(drawTown(50.62, 26.25)) });
    await app.ready();
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  const player = async (name: string, nation: PlayerNation = "volnytsia") => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [name]);
    const id = rows[0]?.id as string;
    await chooseNation(db.pool, id, nation);
    const cookies = { [SESSION_COOKIE]: await createSession(db.pool, id) };
    const call = async <T>(method: "GET" | "POST", url: string, payload?: object) => {
      const reply = await app.inject({ method, url, cookies, ...(payload ? { payload } : {}) });
      return { code: reply.statusCode, body: reply.json() as T & { error?: string } };
    };
    return { id, name, call };
  };
  /** A neighbour with a castle in the drawn town. */
  const host = async (name: string, nation: PlayerNation = "zona", at: LatLng = { lat: 50.62, lng: 26.25 }) => {
    const owner = await player(name, nation);
    const { rows } = await db.pool.query<{ id: string }>(
      `INSERT INTO castles (id, owner_id, faction, cell, cell_center, public_location, placed_at, accrued_at)
       SELECT gen_random_uuid(), $1, 'iron-guild', $4, p, p, now(), now()
       FROM (SELECT ST_SetSRID(ST_MakePoint($3, $2), 4326) AS p) q RETURNING id`,
      [owner.id, at.lat, at.lng, cellOf(at)],
    );
    return { ...owner, castle: rows[0]?.id as string };
  };
  type Player = Awaited<ReturnType<typeof player>>;
  const squads = [
    { troop: "kozak", count: 40 },
    { troop: "strilets", count: 36 },
    { troop: "vershnyk", count: 20 },
  ];
  const duel = async (guest: Player, castle: string, more: object = {}) =>
    guest.call<{ battle: FieldBattleReply }>("POST", `/field/castles/${castle}/duel`, { squads, ...more });

  /** Ends a battle as the test wants it: everybody of the beaten side lies on the ground, and half of the others. */
  const end = async (by: string, battle: string, winner: "attacker" | "defender") => {
    const { rows } = await db.pool.query<FieldBattleRow>("SELECT * FROM field_battles WHERE id = $1", [battle]);
    const { state } = rows[0] as FieldBattleRow;
    state.tick = 5;
    for (const s of state.squads) {
      if (s.side !== winner) s.status = "dead";
      else s.hp = Math.ceil(s.hp / 2);
    }
    await db.pool.query("UPDATE field_battles SET state = $2, clock_from = $3 WHERE id = $1", [
      battle,
      JSON.stringify({ ...state, phase: "fight" }),
      new Date(Date.now() - 24 * HOUR),
    ]);
    return lookAtFieldBattle(db.pool, by, battle);
  };

  it("shows who would come out, and nothing of how many there are", async () => {
    const solomiia = await host("Соломія");
    const guest = await player("Павло");
    const { code, body } = await guest.call<{ duel: DuelPreview }>("GET", `/field/castles/${solomiia.castle}/duel`);
    expect(code).toBe(200);
    const { duel: rules } = loadFieldContent();
    expect(body.duel).toMatchObject({ owner: "Соломія", even: rules.even, loot: rules.win, score: { own: 0, foe: 0 } });
    expect(new Set(body.duel.foes)).toEqual(new Set(["stalker", "shukachka", "pes", "vepr"]));
    expect(JSON.stringify(body)).not.toContain("count");
    const own = await solomiia.call("GET", `/field/castles/${solomiia.castle}/duel`);
    expect([own.code, own.body.error]).toEqual([409, "own_castle"]);
    expect((await duel(solomiia, solomiia.castle)).body.error).toBe("own_castle");
    const nobody = await guest.call("GET", "/field/castles/00000000-0000-4000-8000-000000000000/duel");
    expect(nobody.code).toBe(404);
  });

  it("is fought on the streets by the castle only when the guest is near: a link must not tell where it stands", async () => {
    const solomiia = await host("Соломія");
    const guest = await player("Павло");
    const fieldOf = async () => {
      const { battle } = (await duel(guest, solomiia.castle)).body;
      const { map, stage } = (await guest.call<FieldStageReply>("GET", `/field/battles/${battle.id}/stage`)).body;
      expect(stage).toMatchObject({
        castle: { nation: "zona", hall: 1, aside: true },
        attacker: { name: "Павло" },
        defender: { name: "Соломія" },
      });
      await end(guest.id, battle.id, "attacker");
      return map;
    };
    const ready = loadFieldContent().maps.get(loadFieldContent().duel.field);
    // Nobody knows where the guest is, then they are in another town, then two kilometres away.
    expect(await fieldOf()).toMatchObject({ name: ready?.name, city: ready?.city });
    await savePlayerCell(db.pool, guest.id, { lat: 49.84, lng: 24.03 }, "gps");
    expect((await fieldOf()).name).toBe(ready?.name);
    await savePlayerCell(db.pool, guest.id, { lat: 50.638, lng: 26.25 }, "gps");
    expect((await fieldOf()).city).toBe("Дослідне");
  });

  it("is fought against a copy: the neighbour's own fighters stay at home", async () => {
    const solomiia = await host("Соломія");
    const before = (await getArmy(db.pool, solomiia.id)).army;
    const guest = await player("Павло");
    const { code, body } = await duel(guest, solomiia.castle);
    expect(code).toBe(201);
    expect(body.battle).toMatchObject({ kind: "duel", name: "Герць: Соломія", mine: true, side: "attacker" });
    const theirs = body.battle.view.squads.filter((s) => s.side === "defender");
    expect(theirs.length).toBeGreaterThanOrEqual(2);
    expect(theirs.every((s) => !s.hero)).toBe(true);
    expect((await getArmy(db.pool, solomiia.id)).army).toEqual(before);
    // One at a time at one castle.
    expect((await duel(guest, solomiia.castle)).body.error).toBe("already_there");
    // It is not in the neighbour's list, but they can look at it, from their own side.
    const list = await solomiia.call<{ battles: FieldBattleSummary[] }>("GET", "/field/battles");
    expect(list.body.battles).toEqual([]);
    const seen = await solomiia.call<{ battle: FieldBattleReply }>("GET", `/field/battles/${body.battle.id}`);
    expect(seen.body.battle).toMatchObject({ mine: false, side: "defender", name: "Герць: Павло" });
  });

  it("sends everybody home, pays a little, and counts the score for both", async () => {
    const solomiia = await host("Соломія");
    const guest = await host("Павло", "volnytsia");
    const before = (await getArmy(db.pool, guest.id)).army;
    const gold = await goldBesideLevels(db.pool, guest.id);
    const { win, xp } = loadFieldContent().duel;

    const first = (await duel(guest, solomiia.castle)).body.battle;
    expect((await getArmy(db.pool, guest.id)).army).not.toEqual(before);
    const over = await end(guest.id, first.id, "attacker");
    expect(over).toMatchObject({ status: "finished", winner: "attacker" });
    expect(over.result).toMatchObject({ lost: {}, joined: {}, card: null, loot: win });
    const [mine, theirs] = [guest.castle, solomiia.castle];
    expect(over.result?.duel).toEqual({ rival: "Соломія", castle: theirs, home: mine, own: 1, foe: 0 });
    expect(over.owner_result?.duel).toEqual({ rival: "Павло", castle: mine, home: theirs, own: 0, foe: 1 });
    expect(over.result?.leader).toMatchObject({ xp, out: false });
    const home = await getArmy(db.pool, guest.id);
    expect(home.army).toEqual(before);
    // The first battles still forgive: nothing has been forgiven here.
    expect(home.next.novice).toBe(3);
    expect(await goldBesideLevels(db.pool, guest.id)).toBe(gold + (win.gold ?? 0));

    const second = (await duel(guest, solomiia.castle)).body.battle;
    const lost = await end(guest.id, second.id, "defender");
    expect(lost.result).toMatchObject({ lost: {}, loot: {}, duel: { own: 1, foe: 1 } });
    // The captain fell with the squad, and gets up like everybody.
    expect((await listLeaders(db.pool, guest.id))[0]).toMatchObject({ battleId: null, outUntil: null });
    expect((await getArmy(db.pool, guest.id)).army).toEqual(before);

    // The other way round it is the same score.
    const back = (
      await duel(solomiia, guest.castle, {
        squads: [
          { troop: "stalker", count: 28 },
          { troop: "pes", count: 24 },
        ],
      })
    ).body.battle;
    await end(solomiia.id, back.id, "attacker");
    const yard = await guest.call<YardView>("GET", `/castles/${solomiia.castle}/yard`);
    expect(yard.body.score).toEqual({ own: 1, foe: 2 });
    expect((await solomiia.call<YardView>("GET", `/castles/${guest.castle}/yard`)).body.score).toEqual({
      own: 2,
      foe: 1,
    });
  });

  it("tells the neighbour once a day, and keeps the guest on their list", async () => {
    const solomiia = await host("Соломія");
    const guest = await host("Павло", "volnytsia");
    for (const winner of ["defender", "attacker"] as const) {
      const { battle } = (await duel(guest, solomiia.castle)).body;
      await end(guest.id, battle.id, winner);
    }
    const { notes } = (await solomiia.call<{ notes: NoteView[] }>("GET", "/notes")).body;
    expect(notes.map((n) => [n.title, n.text])).toEqual([["Герць: Павло", "Твої вистояли! Рахунок 1 : 0."]]);
    await solomiia.call("POST", `/castles/${guest.castle}/presents`, { present: "loaf" });
    const decor = await solomiia.call<DecorView>("GET", "/castle/decor");
    expect(decor.body.guests).toMatchObject([{ name: "Павло", present: null, stood: false, castle: guest.castle }]);
    // A present and a battle are two different things, and only one of them stands on the table.
    await guest.call("POST", `/castles/${solomiia.castle}/presents`, { present: "loaf" });
    const again = await solomiia.call<DecorView>("GET", "/castle/decor");
    expect(again.body.guests?.map((g) => [g.present, g.stood])).toEqual([
      ["loaf", null],
      [null, false],
    ]);
    expect((await guest.call<YardView>("GET", `/castles/${solomiia.castle}/yard`)).body.presents).toEqual(["loaf"]);
  });

  it("lets squads with a name fight and go home as they came", async () => {
    const solomiia = await host("Соломія");
    const guest = await player("Павло");
    const add = async (who: string, troop: string, name: string, fighters: number) =>
      (
        await db.pool.query<{ id: string }>(
          `INSERT INTO army_bands (id, player_id, troop, name, fighters, battles)
           VALUES (gen_random_uuid(), $1, $2, $3, $4, 5) RETURNING id`,
          [who, troop, name, fighters],
        )
      ).rows[0]?.id as string;
    await add(solomiia.id, "vepr", "Бурі ікла", 4);
    const mine = await add(guest.id, "kozak", "Сірі свити", 30);
    const before = await getArmy(db.pool, guest.id);
    const { battle } = (
      await duel(guest, solomiia.castle, {
        squads: [{ troop: "kozak", count: 38, band: mine }, ...squads.slice(1)],
      })
    ).body;
    const named = battle.view.squads.filter((s) => s.side === "defender" && s.band).map((s) => s.band?.name);
    expect(named).toEqual(["Бурі ікла"]);
    await end(guest.id, battle.id, "defender");
    const after = await getArmy(db.pool, guest.id);
    expect(after.army).toEqual(before.army);
    expect(after.bands).toEqual(before.bands);
  });

  it("calls the youngest out when everybody is away, and stops paying after a day of practice", async () => {
    const solomiia = await host("Соломія");
    await db.pool.query("UPDATE army_players SET army = '{}' WHERE player_id = $1", [solomiia.id]);
    const guest = await player("Павло");
    await db.pool.query("UPDATE army_players SET drill_day = $2, drill_count = $3 WHERE player_id = $1", [
      guest.id,
      Math.floor(Date.now() / (24 * HOUR)),
      loadFieldContent().campaign.paidDrillsPerDay,
    ]);
    const { duel: view } = (await guest.call<{ duel: DuelPreview }>("GET", `/field/castles/${solomiia.castle}/duel`))
      .body;
    expect(view.foes.length).toBeGreaterThan(1);
    expect(view.loot).toEqual({});
    const { battle } = (await duel(guest, solomiia.castle)).body;
    const over = await end(guest.id, battle.id, "attacker");
    expect(over.result).toMatchObject({ loot: {}, unpaid: true, duel: { own: 1, foe: 0 } });
  });
});
