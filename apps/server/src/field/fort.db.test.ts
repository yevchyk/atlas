import type {
  CastlePreview,
  FieldBattleReply,
  FieldStageReply,
  FortPlan,
  FortView,
  HomeField,
  SiteGround,
  YardOnMap,
} from "@atlas/battle/field";
import {
  type ArmyView,
  cellOf,
  distanceMeters,
  type FortPiece,
  type LatLng,
  type NoteView,
  type PublicCastleView,
  type SlotSquad,
} from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { chooseNation, getArmy } from "../army/service";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { loadCastleRules } from "../castle/config";
import { loadConfig } from "../config";
import { changeWallet, getBalances } from "../economy/wallet";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { around, drawnTiles, drawTown } from "../test/tiles";
import { learnGround } from "../world/ground";
import { loadFieldContent } from "./content";
import { type FieldBattleRow, lookAtFieldBattle, nextLook, settleSieges } from "./service";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const fence = (x: number, y: number, dir: "h" | "v" = "h"): FortPiece => ({ kind: "fence", x, y, dir });
const tower = (x: number, y: number): FortPiece => ({ kind: "archer-tower", x, y });

describe.skipIf(!hasTestDatabase)("castles in the big battles", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let count = 0;

  beforeAll(async () => {
    db = await createTestDatabase();
    const tiles = drawnTiles(drawTown(50.62, 26.25));
    // As in the game: the world keeps away from water, the field of a castle does not.
    learnGround(db.pool, tiles);
    app = buildApp({ config: loadConfig({}), pool: db.pool, tiles });
    await app.ready();
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  const player = async (at: LatLng | null = null) => {
    count += 1;
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [
      `Гравець ${count}`,
    ]);
    const id = rows[0]?.id as string;
    await chooseNation(db.pool, id, "volnytsia");
    await changeWallet(db.pool, id, { gold: 20_000, wood: 200, ore: 200 }, { reason: "dev_grant" });
    if (at) await savePlayerCell(db.pool, id, at, "gps");
    const cookies = { [SESSION_COOKIE]: await createSession(db.pool, id) };
    const call = async <T>(method: "GET" | "POST" | "PUT", url: string, payload?: object) => {
      const reply = await app.inject({ method, url, cookies, ...(payload ? { payload } : {}) });
      return { code: reply.statusCode, body: reply.json() as T & { error?: string; message?: string } };
    };
    return { id, call };
  };
  /** A player whose castle stands in the drawn town. */
  const lord = async (at: LatLng = { lat: 50.62, lng: 26.25 }) => {
    const owner = await player();
    const { rows } = await db.pool.query<{ id: string }>(
      `INSERT INTO castles (id, owner_id, faction, cell, cell_center, public_location, placed_at, accrued_at, stored)
       SELECT gen_random_uuid(), $1, 'iron-guild', $4, p, p, now(), now(), '{"gold": 500}'
       FROM (SELECT ST_SetSRID(ST_MakePoint($3, $2), 4326) AS p) q RETURNING id`,
      [owner.id, at.lat, at.lng, cellOf(at)],
    );
    return { ...owner, at, castle: rows[0]?.id as string };
  };
  const build = (castle: string, building: string, level: number) =>
    db.pool.query(
      `INSERT INTO castle_buildings (castle_id, building, level) VALUES ($1, $2, $3)
       ON CONFLICT (castle_id, building) DO UPDATE SET level = EXCLUDED.level`,
      [castle, building, level],
    );
  /** Between the last street and the river, with no bridge near. */
  const [bankLng, bankLat] = around(50.62, 26.25)(80, 250);
  const bank = { lat: bankLat, lng: bankLng };
  /** Somebody who has already learned enough for a siege. */
  const besieger = async (at: LatLng) => {
    const who = await player(at);
    await db.pool.query("UPDATE players SET level = $2 WHERE id = $1", [
      who.id,
      loadCastleRules().siege.minPlayerLevel,
    ]);
    return who;
  };
  const squads = [
    { troop: "kozak", count: 40 },
    { troop: "strilets", count: 36 },
    { troop: "kozak", count: 40 },
  ];
  const fortOf = async (who: Awaited<ReturnType<typeof lord>>) =>
    (await who.call<{ fort: FortView }>("GET", "/field/fort")).body.fort;
  const planOf = (fort: FortView, more: Partial<FortPlan> = {}): FortPlan => ({
    pieces: fort.ready,
    doctrine: "defensive",
    ...more,
  });

  /** These stand in the places of the castle, the others go with the captain. */
  const guard = async (who: Awaited<ReturnType<typeof lord>>, squads: SlotSquad[]) => {
    const { army } = await getArmy(db.pool, who.id);
    const captain = Object.entries(army).flatMap(([troop, count]) => {
      const left = count - squads.reduce((n, s) => (s.troop === troop ? n + s.count : n), 0);
      const full = loadFieldContent().troops[troop]?.count ?? 1;
      return Array.from({ length: Math.ceil(left / full) }, (_, i) => ({
        troop,
        count: Math.min(full, left - i * full),
      }));
    });
    return who.call("PUT", "/army/slots", { places: { castle: squads, captain } });
  };

  /** Ends a battle as the test wants it: the engine has its own tests. */
  const end = async (by: string, battle: string, winner: "attacker" | "defender", fallen = 0) => {
    const { rows } = await db.pool.query<FieldBattleRow>("SELECT * FROM field_battles WHERE id = $1", [battle]);
    const { state } = rows[0] as FieldBattleRow;
    state.tick = 5;
    for (const s of state.squads) if (s.side !== winner) s.status = "dead";
    for (const t of state.structures.slice(0, fallen)) t.hp = 0;
    await db.pool.query("UPDATE field_battles SET state = $2, clock_from = $3 WHERE id = $1", [
      battle,
      JSON.stringify({ ...state, phase: "fight" }),
      new Date(Date.now() - 24 * HOUR),
    ]);
    return lookAtFieldBattle(db.pool, by, battle);
  };

  it("offers a ready fort on the real streets around the castle and builds what the player has drawn", async () => {
    const homeless = await player();
    expect((await homeless.call("GET", "/field/fort")).body.error).toBe("no_castle");

    const owner = await lord();
    const fort = await fortOf(owner);
    expect(fort).toMatchObject({ townHall: 1, pieces: [], besieged: false, doctrine: "defensive" });
    expect(fort.map.city).toBe("Дослідне");
    expect(fort.ready.some((p) => p.kind === "gate")).toBe(true);
    expect(fort.militia.length).toBeGreaterThan(0);

    const before = await getBalances(db.pool, owner.id);
    const built = await owner.call<{ fort: FortView }>("PUT", "/field/fort", planOf(fort));
    expect(built.code).toBe(200);
    expect(built.body.fort.pieces).toHaveLength(fort.ready.length);
    const after = await getBalances(db.pool, owner.id);
    expect(after.wood).toBeLessThan(before.wood);
    // The same plan once more costs nothing.
    await owner.call("PUT", "/field/fort", planOf(fort));
    expect(await getBalances(db.pool, owner.id)).toEqual(after);
  });

  it("lets the owner practise on the streets by their own castle, and nobody without one", async () => {
    const start = { scenario: "home-streets", army: "own", squads };
    const homeless = await player();
    expect((await homeless.call<{ home: null }>("GET", "/field/home")).body).toEqual({ home: null });
    expect((await homeless.call("POST", "/field/battles", start)).body.error).toBe("no_castle");

    const owner = await lord();
    const { home } = (await owner.call<{ home: HomeField }>("GET", "/field/home")).body;
    expect(home.map.city).toBe("Дослідне");
    const began = await owner.call<{ battle: FieldBattleReply }>("POST", "/field/battles", start);
    expect(began.code).toBe(201);
    const { battle } = began.body;
    expect(battle).toMatchObject({ kind: "scenario", scenario: "home-streets", side: "defender" });
    // Only those who were sent, none of the fighters whom the exercise lends.
    const mine = battle.view.squads.filter((s) => s.side === "defender");
    expect(mine.map((s) => s.troop).sort()).toEqual(squads.map((s) => s.troop).sort());
    // Nobody meets their own nation, and the castle that looks on is the owner's.
    const { map, stage } = (await owner.call<FieldStageReply>("GET", `/field/battles/${battle.id}/stage`)).body;
    expect(map.id).toBe(home.map.id);
    expect(stage.castle).toMatchObject({ ...home.castle, nation: "volnytsia", hall: 1, aside: true });
    expect([stage.attacker.name, stage.defender.name]).toEqual(["Зона", "Вольниця"]);

    // It pays like any other practice battle, and those who live come home.
    const before = await getBalances(db.pool, owner.id);
    await end(owner.id, battle.id, "defender");
    expect((await getBalances(db.pool, owner.id)).gold).toBeGreaterThan(before.gold);
  });

  it("refuses what cannot stand and what cannot be paid for", async () => {
    const owner = await lord();
    const fort = await fortOf(owner);
    const wish = (pieces: FortPiece[]) => owner.call("PUT", "/field/fort", planOf(fort, { pieces }));
    expect((await wish([tower(6, 6)])).body).toMatchObject({
      error: "bad_fort",
      message: expect.stringMatching(/твердиня/),
    });
    const many = fort.ready.filter((p) => p.kind === "fence");
    expect((await wish([...many, ...many])).body.error).toBe("bad_fort");
    // The server alone says what is broken.
    expect((await wish([{ ...fence(1, 1), broken: true }])).code).toBe(400);
    await db.pool.query("UPDATE wallets SET amount = 0 WHERE player_id = $1", [owner.id]);
    expect((await wish(fort.ready)).body.error).toBe("insufficient_resources");
    expect((await fortOf(owner)).pieces).toEqual([]);
  });

  it("pays a fort back when the castle has moved away", async () => {
    const owner = await lord();
    const fort = await fortOf(owner);
    const before = await getBalances(db.pool, owner.id);
    await owner.call("PUT", "/field/fort", planOf(fort));
    await db.pool.query(
      "UPDATE castles SET public_location = ST_SetSRID(ST_MakePoint(26.2503, 50.6203), 4326) WHERE id = $1",
      [owner.castle],
    );
    expect((await fortOf(owner)).pieces).toEqual([]);
    expect(await getBalances(db.pool, owner.id)).toEqual(before);
  });

  it("besieges a castle: rams for the besieger, garrison and townsfolk for the owner", async () => {
    const owner = await lord();
    await owner.call("PUT", "/field/fort", planOf(await fortOf(owner), { doctrine: "focus-strongest" }));
    await guard(owner, [{ troop: "kozak", count: 30 }]);
    const home = (await getArmy(db.pool, owner.id)).army;
    const enemy = await besieger(owner.at);

    const look = await enemy.call<{ castle: CastlePreview }>("GET", `/field/castles/${owner.castle}`);
    expect(look.body.castle).toMatchObject({ problem: null, format: "long" });
    expect(look.body.castle.towers).toBeGreaterThan(0);
    const novice = await (await player(owner.at)).call<{ castle: CastlePreview }>(
      "GET",
      `/field/castles/${owner.castle}`,
    );
    expect(novice.body.castle.problem).toContain("рівня");
    const far = await besieger({ lat: 50.9, lng: 26.25 });
    expect((await far.call("POST", `/field/castles/${owner.castle}`, { squads })).body.error).toBe("siege_refused");
    expect((await owner.call("POST", `/field/castles/${owner.castle}`, { squads })).body.error).toBe("siege_refused");

    const before = await getBalances(db.pool, enemy.id);
    const start = await enemy.call<{ battle: FieldBattleReply }>("POST", `/field/castles/${owner.castle}`, {
      squads,
      leader: "captain",
    });
    expect(start.code).toBe(201);
    const { battle } = start.body;
    expect(battle).toMatchObject({ kind: "siege", side: "attacker", army: "own", mine: true });
    const troops = (side: string) => battle.view.squads.filter((s) => s.side === side).map((s) => s.troop);
    expect(troops("attacker")).toContain("taran");
    expect(troops("defender")).toContain("kozak");
    expect(battle.view.structures.some((t) => t.kind === "trap")).toBe(false);
    expect(await getBalances(db.pool, enemy.id)).not.toEqual(before);
    // The garrison is busy, and the owner knows it.
    expect((await getArmy(db.pool, owner.id)).army.kozak).toBe((home.kozak ?? 0) - 30);
    const { notes } = (await owner.call<{ notes: NoteView[] }>("GET", "/notes")).body;
    expect(notes[0]).toMatchObject({ title: "Твій замок в облозі", ref: battle.id });

    // The owner watches from the walls and cannot command.
    const seen = await owner.call<{ battle: FieldBattleReply }>("GET", `/field/battles/${battle.id}`);
    expect(seen.body.battle).toMatchObject({ side: "defender", mine: false, auto: true });
    expect(seen.body.battle.view.structures.some((t) => t.kind === "trap")).toBe(true);
    const stage = await owner.call<FieldStageReply>("GET", `/field/battles/${battle.id}/stage`);
    expect(stage.body.stage.player).toBe("defender");
    expect((await owner.call("POST", `/field/battles/${battle.id}/leave`)).code).toBe(404);
    expect((await far.call("GET", `/field/battles/${battle.id}`)).code).toBe(404);
    const list = await owner.call<{ battles: FieldBattleReply[] }>("GET", "/field/battles");
    expect(list.body.battles[0]).toMatchObject({ id: battle.id, mine: false });

    // Nothing is rebuilt under fire, and a second army has to wait.
    const fort = await fortOf(owner);
    expect(fort.besieged).toBe(true);
    expect((await owner.call("PUT", "/field/fort", planOf(fort))).body.error).toBe("besieged");
    const late = await besieger(owner.at);
    expect((await late.call("POST", `/field/castles/${owner.castle}`, { squads })).body.message).toMatch(/в облозі/);
  });

  it("takes a castle: plunder, broken walls, a shield, and the garrison comes home", async () => {
    const owner = await lord();
    await owner.call("PUT", "/field/fort", planOf(await fortOf(owner)));
    await guard(owner, [{ troop: "kozak", count: 40 }]);
    const home = (await getArmy(db.pool, owner.id)).army.kozak ?? 0;
    const enemy = await besieger(owner.at);
    const start = await enemy.call<{ battle: FieldBattleReply }>("POST", `/field/castles/${owner.castle}`, { squads });
    const row = await end(enemy.id, start.body.battle.id, "attacker", 4);
    expect(row).toMatchObject({ status: "finished", winner: "attacker" });
    expect(row.result?.loot.gold).toBeGreaterThan(0);
    expect(row.result?.home.taran).toBeUndefined();
    expect(row.result?.lost.kozak ?? 0).toBe(0);

    const fort = await fortOf(owner);
    expect(fort.pieces.filter((p) => p.broken)).toHaveLength(4);
    expect(fort.besieged).toBe(false);
    // Some of the fallen are healed; the rest are gone.
    const after = (await getArmy(db.pool, owner.id)).army.kozak ?? 0;
    expect(after).toBeLessThan(home);
    expect(after).toBeGreaterThan(home - 40);
    const seen = await owner.call<{ battle: FieldBattleReply }>("GET", `/field/battles/${start.body.battle.id}`);
    expect(seen.body.battle.result).toMatchObject({ broken: 4, taken: { gold: expect.any(Number) } });
    const shut = await (await besieger(owner.at)).call<{ castle: CastlePreview }>(
      "GET",
      `/field/castles/${owner.castle}`,
    );
    expect(shut.body.castle.problem).toMatch(/щит/);

    const before = await getBalances(db.pool, owner.id);
    const mended = await owner.call<{ fort: FortView }>("POST", "/field/fort/repair");
    expect(mended.body.fort.pieces.some((p) => p.broken)).toBe(false);
    expect((await getBalances(db.pool, owner.id)).wood).toBeLessThan(before.wood);
  });

  it("holds a castle: no plunder and no shield, but its fighters are free again", async () => {
    const owner = await lord();
    await owner.call("PUT", "/field/fort", planOf(await fortOf(owner)));
    await guard(owner, [{ troop: "kozak", count: 40 }]);
    const home = (await getArmy(db.pool, owner.id)).army;
    const enemy = await besieger(owner.at);
    const start = await enemy.call<{ battle: FieldBattleReply }>("POST", `/field/castles/${owner.castle}`, { squads });
    const row = await end(enemy.id, start.body.battle.id, "defender");
    expect(row.result?.loot).toEqual({});
    expect((await getArmy(db.pool, owner.id)).army).toEqual(home);
    const { rows } = await db.pool.query("SELECT shield_until FROM castles WHERE id = $1", [owner.castle]);
    expect(rows[0]).toEqual({ shield_until: null });
    const { notes } = (await owner.call<{ notes: NoteView[] }>("GET", "/notes")).body;
    expect(notes[0]?.title).toBe("Замок вистояв");
  });

  it("begins without a besieger who only stands and waits", async () => {
    const owner = await lord();
    const enemy = await besieger(owner.at);
    const start = await enemy.call<{ battle: FieldBattleReply }>("POST", `/field/castles/${owner.castle}`, { squads });
    const { id } = start.body.battle;
    const { deployMinutes } = loadFieldContent().fort.siege;
    const look = await nextLook(db.pool, id);
    expect(look?.at).toBe(new Date(start.body.battle.createdAt).getTime() + deployMinutes * MINUTE);
    await settleSieges(db.pool, { id: owner.castle }, Date.now() + (deployMinutes + 5) * MINUTE);
    const { rows } = await db.pool.query<FieldBattleRow>("SELECT * FROM field_battles WHERE id = $1", [id]);
    expect(rows[0]?.clock_from).not.toBe(null);
    expect(rows[0]?.state.tick).toBeGreaterThan(0);
  });

  it("asks the army for its own nation only", async () => {
    const owner = await lord();
    const view = (await owner.call<{ army: ArmyView }>("GET", "/army")).body;
    expect(JSON.stringify(view)).not.toMatch(/taran/);
  });
  it("gives a yard as wide as the masons have measured", async () => {
    const owner = await lord();
    const wide: FortPiece[] = [tower(0, 6)];
    expect(await fortOf(owner)).toMatchObject({ masonry: 1 });
    // A great town hall alone does not move the walls.
    await build(owner.castle, "town-hall", 3);
    const fort = await fortOf(owner);
    const refused = await owner.call("PUT", "/field/fort", planOf(fort, { pieces: wide }));
    expect(refused.body).toMatchObject({ error: "bad_fort", message: expect.stringMatching(/двор/) });
    await build(owner.castle, "masonry", 3);
    expect((await fortOf(owner)).ready.length).toBeGreaterThan(fort.ready.length);
    expect((await owner.call("PUT", "/field/fort", planOf(fort, { pieces: wide }))).code).toBe(200);

    // Everybody sees how wide the yard is, and the owner what stands in it.
    const near = await owner.call<{ castles: PublicCastleView[] }>(
      "GET",
      `/castles?lat=${owner.at.lat}&lng=${owner.at.lng}&radius=300`,
    );
    const mine = near.body.castles.find((c) => c.id === owner.castle);
    const [a, b] = (mine?.yard ?? []).map(([lng, lat]) => ({ lat, lng }));
    expect(distanceMeters(a as LatLng, b as LatLng)).toBeCloseTo(120, 0);
    const { yard } = (await owner.call<{ yard: YardOnMap }>("GET", "/field/yard")).body;
    expect(yard).toMatchObject({ lines: [], points: [{ kind: "archer-tower" }] });
    const [lng = 0, lat = 0] = yard.points[0]?.at ?? [];
    // On the western edge, half a cell from the border.
    expect(distanceMeters({ lat, lng }, owner.at)).toBeGreaterThan(50);
    expect(distanceMeters({ lat, lng }, owner.at)).toBeLessThan(65);
    expect(lng).toBeLessThan(owner.at.lng);
  });

  it("lets a besieger choose the side, and only those who fly or swim cross the river", async () => {
    const owner = await lord(bank);
    const fort = await fortOf(owner);
    expect(fort.ways).toEqual({ north: "land", east: "water", south: "land", west: "land" });
    const enemy = await besieger(bank);
    const look = await enemy.call<{ castle: CastlePreview }>("GET", `/field/castles/${owner.castle}`);
    const { sides, yard } = look.body.castle;
    expect(yard).toBe(80);
    expect(sides.map(({ side, way }) => [side, way])).toEqual(Object.entries(fort.ways));
    // Those who would watch the river stand where the enemy comes from.
    const [north, east] = sides;
    expect(north?.worth ?? 0).toBeGreaterThan(east?.worth ?? 0);

    const from = (side: string, army: object[]) =>
      enemy.call<{ battle: FieldBattleReply }>("POST", `/field/castles/${owner.castle}`, { squads: army, side });
    const before = await getBalances(db.pool, enemy.id);
    const wet = await from("east", squads);
    expect(wet.body).toMatchObject({ error: "siege_refused", message: expect.stringMatching(/50 %/) });
    expect((await from("up", squads)).code).toBe(400);
    expect(await getBalances(db.pool, enemy.id)).toEqual(before);

    await db.pool.query("UPDATE army_players SET army = army || '{\"vidma\": 10}' WHERE player_id = $1", [enemy.id]);
    const flight = [
      { troop: "vidma", count: 10 },
      { troop: "kozak", count: 40 },
    ];
    const start = await from("east", flight);
    expect(start.code).toBe(201);
    const { view } = start.body.battle;
    const own = view.squads.filter((s) => s.side === "attacker");
    expect(own.map((s) => s.troop).sort()).toEqual(["kozak", "vidma"]);
    for (const s of own) expect(s.x).toBeGreaterThan(fort.castle.x);
    const { notes } = (await owner.call<{ notes: NoteView[] }>("GET", "/notes")).body;
    expect(notes[0]?.text).toMatch(/зі сходу/);
  });

  it("tells before a castle is founded from where it can be besieged", async () => {
    const who = await player(bank);
    const here = `lat=${bank.lat}&lng=${bank.lng}`;
    const { sites } = (await who.call<{ sites: LatLng[] }>("GET", `/castle/sites?${here}`)).body;
    const site = sites[0] as LatLng;
    const look = await who.call<SiteGround>("GET", `/field/site?${here}&siteLat=${site.lat}&siteLng=${site.lng}`);
    expect(look.code).toBe(200);
    if (look.body.ways) expect(Object.keys(look.body.ways)).toEqual(["north", "east", "south", "west"]);
    // Nobody asks about a place of their own.
    const other = `/field/site?${here}&siteLat=${site.lat + 0.001}&siteLng=${site.lng}`;
    expect((await who.call("GET", other)).code).toBe(404);
  });
});
