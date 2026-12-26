import type { FieldBattleReply, FieldBattleSummary, GuardPreview } from "@atlas/battle/field";
import { type Guard, type LatLng, type PlayerNation, playerNationSchema, seededGuard, toldAt } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { gameSources } from "../army/forge";
import { chooseNation, getArmy } from "../army/service";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { loadConfig } from "../config";
import { changeWallet } from "../economy/wallet";
import { forgetPlaces, loadMemory } from "../location/forget";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { goldBesideLevels } from "../test/gold";
import { around, drawnTiles, drawTown } from "../test/tiles";
import { loadGuards } from "../world/guards-config";
import { loadFieldContent } from "./content";
import { newsOfGuards } from "./guards";
import { type FieldBattleRow, lookAtFieldBattle } from "./service";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const town = { lat: 50.62, lng: 26.25 };
const { rules } = loadGuards();

describe.skipIf(!hasTestDatabase)("guards at the sights of the city", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let count = 0;

  /** Museums along the main street, one for every test. */
  const spot = (i: number): LatLng => ({ lat: 50.62, lng: Number((26.25 + (i - 10) * 0.001).toFixed(3)) });
  const museum = (i: number) => `Музей ${i}|${spot(i).lat.toFixed(3)}|${spot(i).lng.toFixed(3)}`;

  beforeAll(async () => {
    db = await createTestDatabase();
    const poi = (name: string, kind: string, { lat, lng }: LatLng) => ({
      layer: "poi",
      tags: { name, class: kind, subclass: kind },
      point: around(lat, lng)(0, 0),
    });
    const sights = [
      ...Array.from({ length: 20 }, (_, i) => poi(`Музей ${i}`, "museum", spot(i))),
      poi("Музей війни", "museum", town),
      poi("Пекарня", "bakery", town),
    ];
    const tiles = drawnTiles([...drawTown(town.lat, town.lng), ...sights]);
    app = buildApp({ config: loadConfig({}), pool: db.pool, tiles });
    await app.ready();
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  const player = async (nation: PlayerNation, at: LatLng | null) => {
    count += 1;
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [
      `Гравець ${count}`,
    ]);
    const id = rows[0]?.id as string;
    await chooseNation(db.pool, id, nation);
    if (at) await savePlayerCell(db.pool, id, at, "gps");
    const cookies = { [SESSION_COOKIE]: await createSession(db.pool, id) };
    const call = async <T>(method: "GET" | "POST", url: string, payload?: object) => {
      const reply = await app.inject({ method, url, cookies, ...(payload ? { payload } : {}) });
      return { code: reply.statusCode, body: reply.json() as T & { error?: string } };
    };
    const look = async (sight: string) =>
      (await call<{ sight: GuardPreview }>("GET", `/guards/sight?id=${encodeURIComponent(sight)}`)).body.sight;
    const stand = (sight: string) =>
      call<{ before: Guard | null; after: Guard; wallet: { gold: number }; left: number }>("POST", "/guards/stand", {
        sight,
      });
    const fight = (sight: string) =>
      call<{ battle: FieldBattleReply }>("POST", "/guards/battle", {
        sight,
        squads: Object.entries(loadFieldContent().campaign.starter[nation] ?? {})
          .slice(0, 2)
          .map(([troop]) => ({ troop, count: 10 })),
      });
    return { id, call, look, stand, fight };
  };

  /** Puts a guard somewhere, long enough ago for the whole city to know. */
  const put = (sight: string, at: LatLng, guard: Guard | null, ago = DAY) =>
    db.pool.query(
      `INSERT INTO guards (sight, location, nation, strength, changed_at)
       VALUES ($1, ST_SetSRID(ST_MakePoint($3, $2), 4326), $4, $5, $6)`,
      [sight, at.lat, at.lng, guard?.nation ?? null, guard?.strength ?? null, new Date(Date.now() - ago)],
    );

  /** Ends a battle as the test wants it; `worn` percent of every squad of the guard are gone. */
  const end = async (playerId: string, battle: string, won: boolean, worn: number) => {
    const { rows } = await db.pool.query<FieldBattleRow>("SELECT * FROM field_battles WHERE id = $1", [battle]);
    const { state } = rows[0] as FieldBattleRow;
    for (const s of state.squads) {
      if (s.side === "defender") s.hp = Math.round((s.maxHp * (100 - worn)) / 100);
      if (s.side === (won ? "defender" : "attacker")) s.status = "dead";
    }
    await db.pool.query("UPDATE field_battles SET state = $2, clock_from = $3 WHERE id = $1", [
      battle,
      JSON.stringify({ ...state, tick: 5, phase: "fight" }),
      new Date(Date.now() - DAY),
    ]);
    return lookAtFieldBattle(db.pool, playerId, battle);
  };

  it("are made of fighters their nations have", async () => {
    const { troops } = await gameSources(db.pool);
    expect(loadFieldContent().maps.has(rules.field)).toBe(true);
    for (const nation of playerNationSchema.options) {
      const own = Object.keys(loadFieldContent().campaign.starter[nation] ?? {});
      const army = rules.armies[nation] ?? [];
      expect(army.filter((s) => !troops[s.troop])).toEqual([]);
      expect(army.map((s) => s.troop).every((t) => own.includes(t))).toBe(true);
    }
  });

  it("stand only at real sights, and only whoever is there can do something about them", async () => {
    const [here, id] = [spot(0), museum(0)];
    await put(id, here, null);
    const near = await player("volnytsia", here);
    expect(await near.look(id)).toMatchObject({ sight: id, name: "Музей 0", guard: null, foe: null, problem: null });
    expect((await near.look(id)).call).toBeNull();
    for (const wrong of ["Музей 99|50.620|26.250", "Музей війни|50.620|26.250", "Пекарня|50.620|26.250", "Музей 0"]) {
      expect((await near.stand(wrong)).body.error).toMatch(/not_found/);
    }
    const far = await player("volnytsia", { lat: 50.67, lng: 26.25 });
    expect((await far.stand(id)).body.error).toBe("too_far");
    expect((await far.fight(id)).body.error).toBe("too_far");
    expect((await far.look(id)).problem).toMatch(/ближче/);
    const lost = await player("volnytsia", null);
    expect((await lost.stand(id)).body.error).toBe("location_required");
    expect((await app.inject({ method: "GET", url: "/guards" })).statusCode).toBe(401);
  });

  it("are put where nobody stands and made stronger for gold, a few times a day", async () => {
    const [here, id] = [spot(1), museum(1)];
    await put(id, here, null);
    const one = await player("volnytsia", here);
    const first = await one.stand(id);
    expect(first).toMatchObject({
      code: 200,
      body: { before: null, after: { nation: "volnytsia", strength: 1 }, wallet: rules.stand, left: rules.perDay - 1 },
    });
    expect(await goldBesideLevels(db.pool, one.id)).toBe(rules.stand.gold);
    // An empty purse changes nothing, and the try is not counted.
    expect((await one.stand(id)).body.error).toBe("insufficient_resources");
    expect(await one.look(id)).toMatchObject({ guard: { strength: 1 }, left: rules.perDay - 1 });
    await changeWallet(db.pool, one.id, { gold: 1000 }, { reason: "dev_grant" });
    const gold = await goldBesideLevels(db.pool, one.id);
    expect((await one.stand(id)).body).toMatchObject({ after: { strength: 2 }, wallet: { gold: -100 } });
    expect(await goldBesideLevels(db.pool, one.id)).toBe(gold - (rules.raise.gold ?? 0));
    for (let i = 2; i < rules.perDay; i++) expect((await one.stand(id)).code).toBe(200);
    expect((await one.stand(id)).body.error).toBe("enough_today");
    expect((await one.look(id)).left).toBe(0);

    const other = await player("zona", here);
    expect((await other.stand(id)).body.error).toBe("other_guard");
    expect((await one.fight(id)).body.error).toBe("own_guard");

    const strong = museum(2);
    await put(strong, spot(2), { nation: "zona", strength: rules.worth.length });
    const third = await player("zona", spot(2));
    expect((await third.stand(strong)).body.error).toBe("guard_full");
    expect((await third.look(strong)).left).toBe(rules.perDay);
  });

  it("let only one of two sides in when both come at the same moment", async () => {
    const [here, id] = [spot(12), museum(12)];
    await put(id, here, null);
    const all = await Promise.all((["volnytsia", "zona"] as const).map((nation) => player(nation, here)));
    const came = await Promise.all(all.map((p) => p.stand(id)));
    expect(came.map((c) => c.code).filter((code) => code === 200)).toHaveLength(1);
    const lucky = came.findIndex((c) => c.code === 200);
    expect(came[1 - lucky]?.body.error).toBe("other_guard");
    expect(await all[1 - lucky]?.look(id)).toMatchObject({ guard: came[lucky]?.body.after, left: rules.perDay });
    // A thumb that has touched the key twice stands guard once: the second time costs gold.
    const [free, hasty] = [museum(13), await player("kniazivstvo", spot(13))];
    await put(free, spot(13), null);
    const twice = await Promise.all([hasty.stand(free), hasty.stand(free)]);
    expect(twice.map((t) => t.code).sort()).toEqual([200, 409]);
    expect((await hasty.look(free)).guard).toEqual({ nation: "kniazivstvo", strength: 1 });
  });

  it("are changed by a victory, and nobody falls", async () => {
    const [here, id] = [spot(3), museum(3)];
    await put(id, here, { nation: "zona", strength: 2 });
    const { id: me, look, fight } = await player("kniazivstvo", here);
    const seen = await look(id);
    expect(seen).toMatchObject({
      guard: { nation: "zona", strength: 2 },
      foe: { name: "Варта Зони", loot: rules.win },
    });
    expect(seen.foe?.worth).toBe(rules.worth[1]);

    const army = (await getArmy(db.pool, me)).army;
    const gold = await goldBesideLevels(db.pool, me);
    const { battle } = (await fight(id)).body;
    expect(battle).toMatchObject({ kind: "guard", sight: id, name: "Варта Зони, Музей 3", side: "attacker" });
    expect((await fight(id)).body.error).toBe("already_there");
    const over = await end(me, battle.id, true, 100);
    expect(over.result).toMatchObject({
      lost: {},
      loot: rules.win,
      guard: { before: { nation: "zona", strength: 2 }, after: { nation: "kniazivstvo", strength: 1 } },
      leader: { out: false },
    });
    expect((await getArmy(db.pool, me)).army).toEqual(army);
    expect(await goldBesideLevels(db.pool, me)).toBe(gold + (rules.win.gold ?? 0));
    expect((await look(id)).guard).toEqual({ nation: "kniazivstvo", strength: 1 });
  });

  it("are worn down together by those who lose", async () => {
    const [here, id] = [spot(4), museum(4)];
    await put(id, here, { nation: "zona", strength: 2 });
    const lose = async (worn: number) => {
      const one = await player("volnytsia", here);
      return (await end(one.id, (await one.fight(id)).body.battle.id, false, worn)).result?.guard;
    };
    expect(await lose(rules.wear - 10)).toEqual({
      before: { nation: "zona", strength: 2 },
      after: { nation: "zona", strength: 2 },
    });
    expect((await lose(rules.wear + 10))?.after).toEqual({ nation: "zona", strength: 1 });
    // While one of them was fighting, somebody else has come: the new ones are fresh.
    const late = await player("volnytsia", here);
    const { battle } = (await late.fight(id)).body;
    expect((await lose(rules.wear + 10))?.after).toBeNull();
    expect((await (await player("kniazivstvo", here)).stand(id)).code).toBe(200);
    expect((await end(late.id, battle.id, false, 90)).result?.guard?.after).toEqual({
      nation: "kniazivstvo",
      strength: 1,
    });
  });

  it("tell the city about a change later, and nobody who has made it", async () => {
    const [here, id] = [spot(5), museum(5)];
    await put(id, here, null, 2 * DAY);
    const now = Date.now();
    const one = await player("volnytsia", here);
    const other = await player("zona", { lat: 50.64, lng: 26.25 });
    const heard = async (at: number) =>
      (await newsOfGuards(db.pool, other.id, at)).find((g) => g.sight === id)?.guard ??
      ((await newsOfGuards(db.pool, other.id, at)).some((g) => g.sight === id) ? null : "nothing");
    const before = seededGuard(id, now, rules) === null ? "nothing" : null;
    expect(await heard(now)).toBe(before);
    await one.stand(id);
    expect(await heard(now)).toBe(before);
    expect((await other.look(id)).guard).toBeNull();
    const { rows } = await db.pool.query<{ changed_at: Date }>("SELECT * FROM guards WHERE sight = $1", [id]);
    const told = toldAt(rows[0]?.changed_at.getTime() ?? 0, rules);
    expect(await heard(told - 1)).toBe(before);
    expect(await heard(told)).toEqual({ nation: "volnytsia", strength: 1 });
    // Neither the row of the sight nor the journal of the purse says who and where.
    expect(JSON.stringify(rows)).not.toContain(one.id);
    const journal = await db.pool.query("SELECT ref, reason FROM wallet_ledger WHERE player_id = $1", [one.id]);
    expect(JSON.stringify(journal.rows)).not.toContain("Музей");
    expect(journal.rows).toContainEqual({ ref: null, reason: "guard" });
    // Far away nobody asks.
    const abroad = await player("zona", { lat: 49.84, lng: 24.03 });
    expect(await newsOfGuards(db.pool, abroad.id, told)).toEqual([]);
  });

  it("forget where a battle was, and a guard nobody has come back to", async () => {
    const [here, id] = [spot(6), museum(6)];
    await put(id, here, { nation: "zona", strength: 1 });
    const { id: me, call, fight } = await player("volnytsia", here);
    const { battle } = (await fight(id)).body;
    await end(me, battle.id, true, 100);
    const later = Date.now() + (Math.max(loadMemory().placeDays, rules.keepDays) + 1) * DAY;
    await forgetPlaces(db.pool, later);
    const { rows } = await db.pool.query("SELECT * FROM field_battles WHERE id = $1", [battle.id]);
    expect(JSON.stringify(rows)).not.toContain("Музей 6");
    expect(rows[0]).toMatchObject({ target: null, place_id: null, winner: "attacker" });
    expect((await db.pool.query("SELECT 1 FROM guards WHERE sight = $1", [id])).rows).toEqual([]);
    const list = (await call<{ battles: FieldBattleSummary[] }>("GET", "/field/battles")).body.battles;
    expect(list.some((b) => b.id === battle.id)).toBe(false);
    const notes = await db.pool.query("SELECT title, body FROM notes WHERE player_id = $1", [me]);
    expect(JSON.stringify(notes.rows)).not.toContain("Музей");
  });
});
