import type { FieldBattleReply } from "@atlas/battle/field";
import { type ArmyView, CASTLE, GATE, type HolderView, type SlotSquad } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { loadConfig } from "../config";
import { loadFieldContent } from "../field/content";
import { type FieldBattleRow, lookAtFieldBattle } from "../field/service";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { CAPTAIN } from "./leaders";
import { chooseNation, getArmy, nightWatch } from "./service";

const HOUR = 3_600_000;

describe.skipIf(!hasTestDatabase)("places for squads (needs TEST_DATABASE_URL)", () => {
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

  let n = 0;
  const player = async () => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [
      `Гетьман ${++n}`,
    ]);
    const id = rows[0]?.id as string;
    await chooseNation(db.pool, id, "volnytsia");
    const cookies = { [SESSION_COOKIE]: await createSession(db.pool, id) };
    const call = async (method: "GET" | "PUT" | "POST", url: string, payload?: object) => {
      const reply = await app.inject({ method, url, cookies, ...(payload ? { payload } : {}) });
      return { code: reply.statusCode, body: reply.json() };
    };
    return { id, call };
  };
  const at = (army: ArmyView, holder: string) => army.holders.find((h) => h.id === holder) as HolderView;
  const give = (id: string, army: Record<string, number>) =>
    db.pool.query("UPDATE army_players SET army = $2 WHERE player_id = $1", [id, JSON.stringify(army)]);
  /** A hero made of a card. */
  const hero = async (id: string) => {
    const { rows } = await db.pool.query<{ card_id: string }>(
      `WITH c AS (INSERT INTO player_cards (player_id, creature_id, kind) VALUES ($1, 'moss-sentinel', 'permanent')
                  RETURNING id, player_id)
       INSERT INTO heroes (card_id, player_id, promoted_at) SELECT id, player_id, now() FROM c RETURNING card_id`,
      [id],
    );
    return rows[0]?.card_id as string;
  };
  const total = (army: ArmyView, troop: string) =>
    [...army.holders.flatMap((h) => h.here), ...army.gate]
      .filter((s) => s.troop === troop)
      .reduce((sum, s) => sum + s.count, 0);

  it("puts the first army with the captain, squad by squad", async () => {
    const { id } = await player();
    const army = await getArmy(db.pool, id);
    expect(army.holders.map((h) => [h.id, h.most])).toEqual([
      [CAPTAIN, 7],
      [CASTLE, 7],
    ]);
    expect(at(army, CAPTAIN).here).toHaveLength(6);
    expect(at(army, CASTLE).here).toEqual([]);
    expect(army.barracks).toBe(0);
    expect(army.gate).toEqual([]);
    for (const [troop, count] of Object.entries(army.army)) expect(total(army, troop)).toBe(count);
  });

  it("loses nobody of a large army: whoever does not fit waits at the gate", async () => {
    const { id, call } = await player();
    await give(id, { kozak: 40 * 20, wolf: 7 });
    const army = await getArmy(db.pool, id);
    expect(at(army, CAPTAIN).here).toHaveLength(7);
    expect(at(army, CASTLE).here).toHaveLength(7);
    expect(total(army, "kozak")).toBe(800);
    expect(army.gate).toContainEqual({ troop: "wolf", count: 7 });

    // Somebody goes for good, and the next one has a place at once.
    const gone = await call("POST", "/army/slots/release", { holder: CASTLE, troop: "kozak", count: 40 });
    expect(gone.code).toBe(200);
    expect(gone.body.army.kozak).toBe(760);
    expect(at(gone.body, CASTLE).here).toHaveLength(7);
    expect(gone.body.gate).toHaveLength(army.gate.length - 1);
    const twice = await call("POST", "/army/slots/release", { holder: CASTLE, troop: "kozak", count: 39 });
    expect(twice).toMatchObject({ code: 409, body: { error: "not_there" } });
    expect((await call("POST", "/army/slots/release", { holder: GATE, troop: "wolf", count: 7 })).body.army.wolf).toBe(
      undefined,
    );
  });

  it("lets the player move squads, and never makes anybody up", async () => {
    const { id, call } = await player();
    const before = await getArmy(db.pool, id);
    const [first, ...rest] = at(before, CAPTAIN).here as [SlotSquad, ...SlotSquad[]];
    const moved = await call("PUT", "/army/slots", { places: { [CASTLE]: [first], [CAPTAIN]: rest } });
    expect(moved.code).toBe(200);
    expect(at(moved.body, CASTLE).here).toEqual([first]);
    expect(at(moved.body, CAPTAIN).here).toEqual(rest);
    // A made-up crowd is cut down to those who are really there.
    const lied = await call("PUT", "/army/slots", {
      places: { [CASTLE]: Array.from({ length: 20 }, () => ({ troop: "zmii", count: 5 })), [CAPTAIN]: [] },
    });
    expect(lied.body.army).toEqual(before.army);
    expect(total(lied.body, "zmii")).toBe(0);
    for (const [troop, count] of Object.entries(before.army)) expect(total(lied.body, troop)).toBe(count);
    expect((await call("PUT", "/army/slots", { places: { castle: [{ troop: "kozak", count: 0 }] } })).code).toBe(400);
    expect((await app.inject({ method: "PUT", url: "/army/slots", payload: { places: {} } })).statusCode).toBe(401);
  });

  it("sends a hero with their own squads and those of the castle, and keeps their places", async () => {
    const { id, call } = await player();
    const other = await hero(id);
    const own = [
      { troop: "kozak", count: 40 },
      { troop: "kozak", count: 40 },
    ];
    await call("PUT", "/army/slots", {
      places: {
        [CAPTAIN]: own,
        [CASTLE]: [{ troop: "vershnyk", count: 20 }],
        [other]: [{ troop: "strilets", count: 36 }],
      },
    });
    const go = (squads: SlotSquad[]) =>
      call("POST", "/field/battles", { scenario: "rynok-streets", army: "own", squads, leader: CAPTAIN });
    const refused = await go([
      { troop: "kozak", count: 40 },
      { troop: "strilets", count: 36 },
      { troop: "strilets", count: 36 },
    ]);
    expect(refused).toMatchObject({ code: 409, body: { error: "not_with_hero" } });
    expect((await getArmy(db.pool, id)).leaders.every((l) => l.battleId === null)).toBe(true);
    const many = await go(Array.from({ length: 8 }, () => ({ troop: "kozak", count: 5 })));
    expect(many.body.error).toBe("bad_squad");

    const start = await go([
      { troop: "kozak", count: 40 },
      { troop: "vershnyk", count: 20 },
    ]);
    expect(start.code).toBe(201);
    const battle = (start.body as { battle: FieldBattleReply }).battle;
    const meanwhile = await getArmy(db.pool, id);
    expect(at(meanwhile, CAPTAIN).away).toHaveLength(2);
    expect(at(meanwhile, CAPTAIN).here).toEqual([{ troop: "kozak", count: 40 }]);
    // Nobody joins a hero who is away, but a squad that has stayed may go to another one.
    const swap = await call("PUT", "/army/slots", {
      places: { [CAPTAIN]: [{ troop: "strilets", count: 36 }], [other]: [{ troop: "kozak", count: 40 }] },
    });
    expect(at(swap.body, CAPTAIN).here).toEqual([]);
    expect(at(swap.body, other).here).toContainEqual({ troop: "kozak", count: 40 });

    const { rows } = await db.pool.query<FieldBattleRow>("SELECT * FROM field_battles WHERE id = $1", [battle.id]);
    const { state } = rows[0] as FieldBattleRow;
    for (const s of state.squads) if (s.side !== battle.side) s.status = "dead";
    await db.pool.query("UPDATE field_battles SET state = $2, clock_from = $3 WHERE id = $1", [
      battle.id,
      JSON.stringify({ ...state, tick: 5, phase: "fight" }),
      new Date(Date.now() - HOUR),
    ]);
    expect((await lookAtFieldBattle(db.pool, id, battle.id)).status).toBe("finished");
    const after = await getArmy(db.pool, id);
    expect(at(after, CAPTAIN).away).toEqual([]);
    expect(at(after, CAPTAIN).here.map((s) => s.troop)).toEqual(expect.arrayContaining(["kozak", "vershnyk"]));
  });

  it("leaves even a squad with a name at the gate when all places are taken, and nobody counts on them at night", async () => {
    const { id, call } = await player();
    const add = (name: string) =>
      db.pool.query(
        `INSERT INTO army_bands (id, player_id, troop, name, fighters, battles, traits)
         VALUES (gen_random_uuid(), $1, 'wolf', $2, 5, 2, '[]')`,
        [id, name],
      );
    await add("Сірі");
    await give(id, { kozak: 40 * 13 });
    await call("PUT", "/army/slots", { places: {} });
    await add("Пізні");
    const { gate, bands } = await getArmy(db.pool, id);
    const late = bands.find((b) => b.name === "Пізні");
    expect(gate).toEqual([{ troop: "wolf", count: 5, band: late?.id }]);
    expect((await nightWatch(db.pool, id)).map((s) => s.band.name)).toEqual(["Сірі"]);
    const gone = await call("POST", "/army/slots/release", { holder: GATE, ...gate[0] });
    expect(gone.body).toMatchObject({ gate: [], bands: [{ name: "Сірі" }] });
    expect(gone.body.army.wolf).toBe(undefined);
  });

  it("takes from a building as many as find a place, and the others go on waiting", async () => {
    const { id, call } = await player();
    await db.pool.query("INSERT INTO army_dwellings (player_id, dwelling, level, since) VALUES ($1, 'kurin', 1, $2)", [
      id,
      JSON.stringify({ kozak: Date.now() - 30 * 24 * HOUR }),
    ]);
    const waiting = () =>
      getArmy(db.pool, id).then((a) =>
        a.dwellings.find((d) => d.id === "kurin")?.stock.find((s) => s.troop === "kozak"),
      );
    const ready = (await waiting())?.ready ?? 0;
    expect(ready).toBeGreaterThan(5);
    // Fourteen places, all taken; one of them could hold five kozaks more.
    await give(id, { strilets: 36 * 13, kozak: 35 });
    const took = await call("POST", "/army/dwellings/kurin/take");
    expect(took.body.taken).toEqual({ kozak: 5 });
    expect((await waiting())?.ready).toBe(ready - 5);
    const full = await call("POST", "/army/dwellings/kurin/take");
    expect(full).toMatchObject({ code: 409, body: { error: "no_room" } });
    expect((await waiting())?.ready).toBe(ready - 5);
  });

  it("gives more places with a better building", async () => {
    const { id } = await player();
    await db.pool.query(
      `WITH c AS (
         INSERT INTO castles (id, owner_id, faction, cell, cell_center, public_location, placed_at, accrued_at)
         SELECT gen_random_uuid(), $1, 'grove-wardens', 'x', p, p, now(), now()
         FROM (SELECT ST_SetSRID(ST_MakePoint(26.2, 50.6), 4326) AS p) q RETURNING id)
       INSERT INTO castle_buildings (castle_id, building, level) SELECT id, 'barracks', 3 FROM c`,
      [id],
    );
    const { hero, castle } = loadFieldContent().slots.levels[2] as { hero: number; castle: number };
    const army = await getArmy(db.pool, id);
    expect(army.barracks).toBe(3);
    expect(army.holders.map((h) => h.most)).toEqual([hero, castle]);
  });
});
