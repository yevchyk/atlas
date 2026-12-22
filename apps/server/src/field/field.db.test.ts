import { type FieldBattleReply, type FieldStart, forecast, prepareField, scenarioMap } from "@atlas/battle/field";
import type { Army } from "@atlas/shared";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { chooseNation, getArmy } from "../army/service";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { loadConfig } from "../config";
import { getBalances } from "../economy/wallet";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { loadFieldContent } from "./content";
import {
  type FieldBattleRow,
  leaveFieldBattle,
  lookAtFieldBattle,
  nextLook,
  orderFieldBattle,
  refreshFieldBattle,
  setFieldAuto,
  startFieldBattle,
} from "./service";

const MINUTE = 60_000;
const tryout: FieldStart = { scenario: "basiv-kut-meadow", army: "scenario", doctrine: "aggressive", squads: [] };
const own: FieldStart = {
  scenario: "rynok-streets",
  army: "own",
  format: "medium",
  doctrine: "defensive",
  squads: [
    { troop: "kozak", count: 40 },
    { troop: "kozak", count: 40 },
    { troop: "strilets", count: 36 },
    { troop: "vershnyk", count: 20 },
  ],
};

describe.skipIf(!hasTestDatabase)("big battles on the server", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let count = 0;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
    await app.ready();
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  const player = async (nation: "volnytsia" | null = "volnytsia") => {
    count += 1;
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [
      `Гравець ${count}`,
    ]);
    const id = rows[0]?.id as string;
    if (nation) await chooseNation(db.pool, id, nation);
    const cookies = { [SESSION_COOKIE]: await createSession(db.pool, id) };
    const call = (method: "GET" | "POST", url: string, payload?: object) =>
      app.inject({ method, url, cookies, ...(payload ? { payload } : {}) }) as Promise<LightMyRequestResponse>;
    return { id, call };
  };
  const rowOf = async (id: string) =>
    (await db.pool.query<FieldBattleRow>("SELECT * FROM field_battles WHERE id = $1", [id])).rows[0] as FieldBattleRow;
  /** As if the player had closed the game some time ago. */
  const away = (id: string, minutes = 60) =>
    db.pool.query(
      `UPDATE field_battles SET seen_at = now() - make_interval(mins => $2),
         noted_at = noted_at - make_interval(mins => $2) WHERE id = $1`,
      [id, minutes],
    );
  const notesOf = async (id: string) =>
    (await db.pool.query<{ body: string }>("SELECT body FROM notes WHERE ref = $1 ORDER BY id", [id])).rows.map(
      (r) => r.body,
    );
  const sum = (army: Army) => Object.values(army).reduce((a, b) => a + b, 0);

  it("goes by the clock: the same battle, however often somebody looks", async () => {
    const { id } = await player();
    const now = Date.now();
    const battle = await startFieldBattle(db.pool, id, { ...tryout, format: "medium" }, now);
    expect(battle.state).toMatchObject({ tick: 1, phase: "fight" });
    // A twin of the same battle that nobody looks at until the end.
    const twin = "00000000-0000-4000-8000-00000000000a";
    await db.pool.query(
      `INSERT INTO field_battles (id, player_id, scenario, side, army, state, events, clock_from)
       SELECT $2, player_id, scenario, side, army, state, events, clock_from FROM field_battles WHERE id = $1`,
      [battle.id, twin],
    );
    expect((await lookAtFieldBattle(db.pool, id, battle.id, now + 59_000)).state.tick).toBe(1);
    expect((await lookAtFieldBattle(db.pool, id, battle.id, now + 60_000)).state.tick).toBe(2);
    for (const minute of [7, 8, 20, 33.5]) {
      expect((await lookAtFieldBattle(db.pool, id, battle.id, now + minute * MINUTE)).state.tick).toBe(
        Math.floor(minute) + 1,
      );
    }
    const watched = await lookAtFieldBattle(db.pool, id, battle.id, now + 45 * MINUTE);
    const alone = await lookAtFieldBattle(db.pool, id, twin, now + 45 * MINUTE);
    expect(alone.state).toEqual({ ...watched.state, id: alone.state.id });
    // A clock that jumps back plays nothing twice.
    expect((await lookAtFieldBattle(db.pool, id, battle.id, now + 10 * MINUTE)).state).toEqual(watched.state);
  });

  it("takes fighters from home for the battle and gives back the living and the healed", async () => {
    const { id } = await player();
    const before = (await getArmy(db.pool, id)).army;
    const now = Date.now();
    const battle = await startFieldBattle(db.pool, id, own, now);
    const during = await getArmy(db.pool, id);
    expect(during.army).toEqual({ strilets: 36, kharakternyk: 24 });
    expect(during.away).toEqual({ kozak: 80, strilets: 36, vershnyk: 20 });

    const done = await refreshFieldBattle(db.pool, battle.id, now + 250 * MINUTE);
    expect(done.status).toBe("finished");
    const result = done.result as NonNullable<typeof done.result>;
    for (const [troop, sent] of Object.entries(done.sent)) {
      expect((result.home[troop] ?? 0) + (result.lost[troop] ?? 0), troop).toBe(sent);
    }
    const after = (await getArmy(db.pool, id)).army;
    expect(sum(after)).toBe(sum(before) - sum(result.lost) + sum(result.joined));
    const gold = (await getBalances(db.pool, id)).gold;
    expect(gold).toBe(done.winner === done.side ? loadFieldContent().campaign.rewards.medium.gold : 0);
    // Nothing is paid twice.
    await refreshFieldBattle(db.pool, battle.id, now + 500 * MINUTE);
    expect((await getArmy(db.pool, id)).army).toEqual(after);
    expect((await getBalances(db.pool, id)).gold).toBe(gold);
  });

  it("brings loot, new fighters and sometimes a card for a victory", async () => {
    const { id } = await player();
    let wins = 0;
    let cards = 0;
    const { campaign, scenarios } = loadFieldContent();
    for (let i = 0; i < 12; i++) {
      await db.pool.query("UPDATE army_players SET army = $2, cards = '[]' WHERE player_id = $1", [
        id,
        JSON.stringify({ kozak: 80, strilets: 72, vershnyk: 20 }),
      ]);
      const now = Date.now();
      const battle = await startFieldBattle(db.pool, id, { ...own, doctrine: "aggressive" }, now);
      await setFieldAuto(db.pool, id, battle.id, true, now);
      const gold = (await getBalances(db.pool, id)).gold;
      const done = await refreshFieldBattle(db.pool, battle.id, now + 250 * MINUTE);
      const earned = (await getBalances(db.pool, id)).gold - gold;
      const army = await getArmy(db.pool, id);
      if (done.winner === done.side) {
        wins += 1;
        expect(earned).toBe(campaign.rewards.medium.gold);
        const [joined] = Object.keys(done.result?.joined ?? {});
        if (joined) expect(scenarios.get("rynok-streets")?.defender.squads.map((s) => s.troop)).toContain(joined);
        if (done.result?.card) {
          cards += 1;
          expect(done.result.card).toBe("mavka-grove");
          expect(army.dwellings.find((d) => d.id === "mavka-grove")?.open).toBe(true);
        }
      } else {
        expect(earned).toBe(0);
        expect(done.result).toMatchObject({ joined: {}, loot: {}, card: null });
      }
    }
    expect(wins).toBeGreaterThan(0);
    expect(cards).toBeLessThanOrEqual(wins);
  });

  it("lets a player lead four battles, even when five start at once", async () => {
    const { id } = await player();
    const tries = await Promise.allSettled([1, 2, 3, 4, 5, 6].map(() => startFieldBattle(db.pool, id, tryout)));
    expect(tries.filter((t) => t.status === "fulfilled")).toHaveLength(4);
    for (const t of tries) if (t.status === "rejected") expect(t.reason).toMatchObject({ code: "too_many_battles" });
  });

  it("never sends the same fighters to two battles", async () => {
    const { id } = await player();
    const tries = await Promise.allSettled([1, 2].map(() => startFieldBattle(db.pool, id, own)));
    expect(tries.filter((t) => t.status === "fulfilled")).toHaveLength(1);
    expect(tries.find((t) => t.status === "rejected")).toMatchObject({ reason: { code: "not_enough_fighters" } });
    expect((await getArmy(db.pool, id)).away).toEqual({ kozak: 80, strilets: 36, vershnyk: 20 });
  });

  it("asks for a nation, enough squads and squads of a real size", async () => {
    const { id } = await player(null);
    await expect(startFieldBattle(db.pool, id, own)).rejects.toMatchObject({ code: "no_nation" });
    await chooseNation(db.pool, id, "volnytsia");
    const start = (squads: FieldStart["squads"]) => startFieldBattle(db.pool, id, { ...own, squads });
    await expect(start([{ troop: "kozak", count: 40 }])).rejects.toMatchObject({ code: "too_few_squads" });
    await expect(start([...own.squads, { troop: "kozak", count: 41 }])).rejects.toMatchObject({ code: "bad_squad" });
    await expect(start([...own.squads, { troop: "nobody", count: 1 }])).rejects.toMatchObject({ code: "bad_squad" });
    await expect(startFieldBattle(db.pool, id, { ...tryout, scenario: "mars" })).rejects.toMatchObject({
      code: "unknown_scenario",
    });
    expect((await getArmy(db.pool, id)).away).toEqual({});
  });

  it("stands squads where the player has put them, but never outside the zone", async () => {
    const { id } = await player();
    const { zones } = scenarioMap(
      loadFieldContent().maps.get("basiv-kut") as Parameters<typeof scenarioMap>[0],
      loadFieldContent().scenarios.get("basiv-kut-meadow") as Parameters<typeof scenarioMap>[1],
    );
    const zone = zones.attacker;
    const usual = await startFieldBattle(db.pool, id, tryout);
    const squads = usual.state.squads.filter((s) => s.side === "attacker");
    const at = { x: zone.x, y: zone.y };
    const moved = await startFieldBattle(db.pool, id, {
      ...tryout,
      squads: squads.map((s, i) => ({
        troop: s.troop,
        count: 1,
        ...(i === 0 ? { at } : i === 1 ? { at: { x: zone.x + 20_000, y: zone.y } } : {}),
      })),
    });
    const [first, second] = moved.state.squads;
    expect(Math.hypot((first?.post.x ?? 0) - at.x, (first?.post.y ?? 0) - at.y)).toBeLessThan(1500);
    expect(second?.post).toEqual(squads[1]?.post);
  });

  describe("orders", () => {
    it("cost points, wait for the next tick and are refused when they cannot be given", async () => {
      const { id } = await player();
      const now = Date.now();
      const { id: battle } = await startFieldBattle(db.pool, id, { ...tryout, format: "medium" }, now);
      const hold = (squad: string) =>
        orderFieldBattle(db.pool, id, battle, { type: "hold", squads: [squad] }, now + 1000);
      expect((await hold("a1")).state).toMatchObject({ tick: 1, waiting: [{ side: "attacker" }] });
      for (let i = 0; i < 9; i++) await hold("a2");
      await expect(hold("a3")).rejects.toMatchObject({ code: "refused", problem: "no-points" });
      const later = await lookAtFieldBattle(db.pool, id, battle, now + MINUTE);
      expect(later.state.waiting).toEqual([]);
      expect(later.state.squads.find((s) => s.id === "a1")?.order).toEqual({ kind: "hold" });
      await expect(hold("d1")).rejects.toMatchObject({ code: "refused" });
    });

    it("that are refused still keep the ticks played before them", async () => {
      const { id } = await player();
      const now = Date.now();
      const { id: battle } = await startFieldBattle(db.pool, id, { ...tryout, format: "medium" }, now);
      const bad = orderFieldBattle(
        db.pool,
        id,
        battle,
        { type: "attack", squads: ["a1"], target: "a2" },
        now + 10 * MINUTE,
      );
      await expect(bad).rejects.toMatchObject({ problem: "no-target" });
      expect((await rowOf(battle)).state.tick).toBe(11);
    });
  });

  it("ends when the player gives up: a defeat, but the living come home", async () => {
    const { id } = await player();
    const before = (await getArmy(db.pool, id)).army;
    const battle = await startFieldBattle(db.pool, id, own);
    const left = await leaveFieldBattle(db.pool, id, battle.id);
    expect(left).toMatchObject({ status: "finished", winner: "defender" });
    expect((await getArmy(db.pool, id)).army).toEqual(before);
    await expect(orderFieldBattle(db.pool, id, battle.id, { type: "hold", squads: ["a1"] })).rejects.toMatchObject({
      code: "finished",
    });
  });

  describe("notes", () => {
    it("come at the moment the timer was set for, and not while the player looks", async () => {
      const { id } = await player();
      const now = Date.now();
      const { id: battle } = await startFieldBattle(db.pool, id, { ...tryout, format: "medium" }, now);
      await away(battle);
      const next = await nextLook(db.pool, battle);
      expect(next).not.toBeNull();
      // A moment before nothing is to be told; at that very tick there is.
      await refreshFieldBattle(db.pool, battle, (next?.at ?? 0) - 1000);
      expect(await notesOf(battle)).toEqual([]);
      const row = await refreshFieldBattle(db.pool, battle, next?.at ?? 0);
      expect(row.state.tick).toBe(next?.tick);
      expect(await notesOf(battle)).toHaveLength(1);

      // Somebody who looks at the battle is not told what they see.
      await lookAtFieldBattle(db.pool, id, battle, now + 250 * MINUTE);
      expect(await notesOf(battle)).toHaveLength(1);
    });

    it("do not come one after another, but the end is always told", async () => {
      const { id } = await player();
      const now = Date.now();
      const { id: battle } = await startFieldBattle(db.pool, id, { ...tryout, format: "medium" }, now);
      await away(battle);
      for (let minute = 1; minute <= 250; minute += 5) {
        await refreshFieldBattle(db.pool, battle, now + minute * MINUTE);
      }
      // In real time only a moment has passed: the first event and the end.
      const notes = await notesOf(battle);
      expect(notes).toHaveLength(2);
      expect(notes[1]).toMatch(/Перемога|відступило|розійшлися/);
    });
  });

  it("looks ahead exactly: the forecast without orders comes true", async () => {
    const { id } = await player();
    const battle = await startFieldBattle(db.pool, id, tryout);
    const { maps, scenarios, rules, troops } = loadFieldContent();
    const scenario = scenarios.get(tryout.scenario) as Parameters<typeof scenarioMap>[1];
    const grid = prepareField(scenarioMap(maps.get(scenario.map) as Parameters<typeof scenarioMap>[0], scenario));
    const seen = forecast(battle.state, grid, { rules, troops }, "attacker", ["defender"], 1000);
    const end = await refreshFieldBattle(db.pool, battle.id, battle.clock_from.getTime() + 10 * MINUTE);
    expect(seen?.event).toEqual({ type: "over", winner: end.winner });
    expect(end.state.tick).toBe(battle.state.tick + (seen?.ticks ?? 0));
  });

  describe("over HTTP", () => {
    it("hides the future and the enemy's plans", async () => {
      const { call } = await player();
      const started = await call("POST", "/field/battles", { ...own, doctrine: "aggressive" });
      expect(started.statusCode).toBe(201);
      const { battle } = started.json<{ battle: FieldBattleReply }>();
      const { battle: seen } = (await call("GET", `/field/battles/${battle.id}`)).json<{ battle: FieldBattleReply }>();
      expect(seen.view).not.toHaveProperty("rng");
      expect(JSON.stringify(seen)).not.toMatch(/"rng"|"seed"/);
      for (const s of seen.view.squads.filter((s) => s.side !== seen.side)) {
        expect(s).toMatchObject({ order: { kind: "none" }, condition: null, way: [] });
      }
      expect(Date.parse(seen.nextTickAt as string) - Date.parse(seen.now)).toBeGreaterThan(0);
      expect(seen).toMatchObject({ status: "active", format: "medium", tickSeconds: 60, result: null });
    });

    it("belongs to its player only", async () => {
      const [first, second] = [await player(), await player()];
      const { battle } = (await first.call("POST", "/field/battles", tryout)).json<{ battle: FieldBattleReply }>();
      const url = `/field/battles/${battle.id}`;
      expect((await second.call("GET", url)).statusCode).toBe(404);
      expect((await second.call("POST", `${url}/leave`)).statusCode).toBe(404);
      const order = { order: { type: "hold", squads: ["a1"] } };
      expect((await second.call("POST", `${url}/orders`, order)).statusCode).toBe(404);
      expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
      expect((await second.call("GET", "/field/battles")).json()).toEqual({ battles: [] });
      expect((await first.call("GET", "/field/battles")).json().battles).toHaveLength(1);
      expect((await first.call("POST", `${url}/orders`, order)).statusCode).toBe(200);
    });

    it("turns away what it cannot read", async () => {
      const { call } = await player();
      expect((await call("POST", "/field/battles", { ...tryout, army: "free" })).statusCode).toBe(400);
      expect((await call("GET", "/field/battles/nope")).statusCode).toBe(404);
      const { battle } = (await call("POST", "/field/battles", tryout)).json<{ battle: FieldBattleReply }>();
      const url = `/field/battles/${battle.id}`;
      for (const order of [null, { type: "win" }, { type: "move", squads: ["a1"], path: [{ x: 1.5, y: 2 }] }]) {
        expect((await call("POST", `${url}/orders`, { order })).statusCode).toBe(400);
      }
      const refused = await call("POST", `${url}/orders`, { order: { type: "rally", squads: ["a1"] } });
      expect(refused.statusCode).toBe(409);
      expect(refused.json()).toMatchObject({ error: "refused", problem: "not-fleeing" });
      expect((await call("GET", `${url}?since=-1`)).statusCode).toBe(400);
    });

    it("lists notes and marks them as read", async () => {
      const { id, call } = await player();
      const { id: battle } = await startFieldBattle(db.pool, id, tryout, Date.now() - 20 * MINUTE);
      await away(battle);
      await refreshFieldBattle(db.pool, battle);
      const { notes } = (await call("GET", "/notes")).json();
      expect(notes).toHaveLength(1);
      expect(notes[0]).toMatchObject({ kind: "battle", ref: battle, read: false, title: "Бій на Басовому Куті" });
      const read = await call("POST", "/notes/read", { last: notes[0].id });
      expect(read.json().notes[0].read).toBe(true);
    });
  });
});
