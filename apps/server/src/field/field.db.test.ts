import { type FieldBattleReply, type FieldStart, forecast, prepareField, scenarioMap } from "@atlas/battle/field";
import type { Army, FieldScenario } from "@atlas/shared";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { chooseNation, getArmy } from "../army/service";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { loadConfig } from "../config";
import type { Pool } from "../db/pool";
import { getBalances } from "../economy/wallet";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { goldBesideLevels } from "../test/gold";
import { loadFieldContent } from "./content";
import {
  beginFieldBattle,
  type FieldBattleRow,
  leaveFieldBattle,
  lookAtFieldBattle,
  nextLook,
  orderFieldBattle,
  refreshFieldBattle,
  setFieldAuto,
} from "./service";
import { startFieldBattle as callToField } from "./start";

const MINUTE = 60_000;

/** Calls the squads and starts the clock at once, as somebody does who does not care who stands where. */
/** Ready fields ask no map service for anything. */
const silent = async () => null;

async function startFieldBattle(pool: Pool, player: string, start: FieldStart, now = Date.now()) {
  const { id } = await callToField(pool, silent, player, start);
  return beginFieldBattle(pool, player, id, { doctrine: "aggressive", places: [] }, now) as Promise<
    FieldBattleRow & { clock_from: Date }
  >;
}

const tryout: FieldStart = { scenario: "basiv-kut-meadow", army: "scenario", squads: [] };
const own: FieldStart = {
  scenario: "rynok-streets",
  army: "own",
  format: "medium",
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
    const { army: after, bands } = await getArmy(db.pool, id);
    const named = bands.reduce((n, b) => n + b.count, 0);
    expect(sum(after) + named).toBe(sum(before) - sum(result.lost) + sum(result.joined));
    const gold = await goldBesideLevels(db.pool, id);
    expect(gold).toBe(done.winner === done.side ? loadFieldContent().campaign.rewards.medium.gold : 0);
    // Nothing is paid twice.
    await refreshFieldBattle(db.pool, battle.id, now + 500 * MINUTE);
    expect((await getArmy(db.pool, id)).army).toEqual(after);
    expect(await goldBesideLevels(db.pool, id)).toBe(gold);
  });

  it("brings loot, new fighters and sometimes a card for a victory", async () => {
    const { id } = await player();
    let wins = 0;
    let cards = 0;
    const { campaign, scenarios } = loadFieldContent();
    // The seeds are random and the foe is a little stronger: at least 12 battles, more only while none is won.
    for (let i = 0; i < 12 || (wins === 0 && i < 40); i++) {
      // Squads that have earned a name would take up all the places in the end.
      await db.pool.query("DELETE FROM army_bands WHERE player_id = $1", [id]);
      await db.pool.query(
        "UPDATE army_players SET army = $2, cards = '[]', captain_out_until = NULL WHERE player_id = $1",
        [id, JSON.stringify({ kozak: 80, strilets: 72, vershnyk: 20 })],
      );
      const now = Date.now();
      const battle = await startFieldBattle(db.pool, id, own, now);
      await setFieldAuto(db.pool, id, battle.id, true, now);
      const gold = await goldBesideLevels(db.pool, id);
      const done = await refreshFieldBattle(db.pool, battle.id, now + 250 * MINUTE);
      const earned = (await goldBesideLevels(db.pool, id)) - gold;
      const army = await getArmy(db.pool, id);
      if (done.winner === done.side) {
        wins += 1;
        // Practice at home pays only a few times a day; after that it still teaches.
        const paid = wins <= campaign.paidDrillsPerDay;
        expect(done.result?.unpaid ?? false).toBe(!paid);
        expect(earned).toBe(paid ? campaign.rewards.medium.gold : 0);
        if (!paid) expect(done.result).toMatchObject({ joined: {}, loot: {}, card: null });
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
  }, 20_000);

  it("meets whoever stakes more with a stronger enemy, and pays them more", async () => {
    const { id } = await player();
    const { campaign } = loadFieldContent();
    const [calm, , grim] = campaign.stakes;
    const foes = (row: FieldBattleRow) =>
      row.state.squads.filter((s) => s.side !== row.side).reduce((hp, s) => hp + s.maxHp, 0);
    const meet = async (stake?: string) => {
      const row = await callToField(db.pool, silent, id, { ...own, ...(stake ? { stake } : {}) });
      const met = await rowOf(row.id);
      await db.pool.query("DELETE FROM field_battles WHERE id = $1", [row.id]);
      await db.pool.query("UPDATE army_players SET army = $2, captain_battle = NULL WHERE player_id = $1", [
        id,
        JSON.stringify({ kozak: 80, strilets: 72, vershnyk: 20 }),
      ]);
      return met;
    };
    const [usual, hard, unknown] = [await meet(), await meet(grim?.id), await meet("no-such-stake")];
    expect([usual.stake, hard.stake, unknown.stake]).toEqual([calm?.id, grim?.id, calm?.id]);
    // The strength of an enemy differs by ten percent from battle to battle, and beasts have more life than men.
    expect(foes(hard)).toBeGreaterThan(foes(usual));

    const row = await callToField(db.pool, silent, id, { ...own, stake: grim?.id ?? "" });
    const now = Date.now();
    await beginFieldBattle(db.pool, id, row.id, { doctrine: "aggressive", places: [] }, now);
    // The enemy is on their last legs: a victory for certain.
    await db.pool.query(
      `UPDATE field_battles SET state = jsonb_set(state, '{squads}', (
         SELECT jsonb_agg(CASE WHEN s->>'side' <> side THEN s || '{"hp": 1}' ELSE s END)
         FROM jsonb_array_elements(state->'squads') s)) WHERE id = $1`,
      [row.id],
    );
    const gold = await goldBesideLevels(db.pool, id);
    const done = await refreshFieldBattle(db.pool, row.id, now + 250 * MINUTE);
    expect(done.winner).toBe(done.side);
    const paid = ((campaign.rewards.medium.gold ?? 0) * (grim?.loot ?? 0)) / 100;
    expect(done.result).toMatchObject({ stake: grim?.id, loot: { gold: paid } });
    expect((await goldBesideLevels(db.pool, id)) - gold).toBe(paid);
  });

  it("does not pay for practice beyond the limit of the day", async () => {
    const { id } = await player();
    const { paidDrillsPerDay, leaders } = loadFieldContent().campaign;
    // As after a lost battle, whoever won.
    const lesson = Math.round((leaders.xp.medium * leaders.xpLost) / 100);
    const today = Math.floor(Date.now() / 86_400_000);
    const xpOf = async () => (await db.pool.query("SELECT xp FROM players WHERE id = $1", [id])).rows[0].xp as number;
    let won: Awaited<ReturnType<typeof refreshFieldBattle>> | undefined;
    for (let i = 0; i < 40 && !won; i++) {
      await db.pool.query(
        "UPDATE army_players SET army = $2, drill_day = $3, drill_count = $4, captain_out_until = NULL WHERE player_id = $1",
        [id, JSON.stringify({ kozak: 80, strilets: 72, vershnyk: 20 }), today, paidDrillsPerDay],
      );
      const [now, before] = [Date.now(), await xpOf()];
      const battle = await startFieldBattle(db.pool, id, own, now);
      await setFieldAuto(db.pool, id, battle.id, true, now);
      const done = await refreshFieldBattle(db.pool, battle.id, now + 250 * MINUTE);
      expect(await xpOf()).toBe(before + lesson);
      if (done.winner === done.side) won = done;
    }
    expect(won?.result).toMatchObject({ unpaid: true, joined: {}, loot: {}, card: null });
    expect(await goldBesideLevels(db.pool, id)).toBe(0);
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
    const called = await callToField(db.pool, silent, id, tryout);
    expect(called).toMatchObject({ state: { phase: "deploy", tick: 0 }, clock_from: null });
    expect(await nextLook(db.pool, called.id)).toBeNull();
    // The clock stands while the squads take their places.
    expect((await lookAtFieldBattle(db.pool, id, called.id, Date.now() + 60 * MINUTE)).state.tick).toBe(0);
    const first = called.state.squads.find((s) => s.id === "a1");
    const foe = called.state.squads.find((s) => s.side === "defender");
    const at = { x: zone.x, y: zone.y };
    const places = [
      { squad: "a1", ...at },
      { squad: "a2", x: zone.x + 20_000, y: zone.y },
      { squad: foe?.id as string, ...at },
    ];
    const begun = await beginFieldBattle(db.pool, id, called.id, { doctrine: "defensive", places });
    const post = (squad?: string) => begun.state.squads.find((s) => s.id === squad)?.post;
    expect(post("a1")).not.toEqual(first?.post);
    expect(Math.hypot((post("a1")?.x ?? 0) - at.x, (post("a1")?.y ?? 0) - at.y)).toBeLessThan(1500);
    // Too far to the side: the second one is not there, but still in the zone.
    expect(Math.abs((post("a2")?.x ?? 0) - zone.x)).toBeLessThanOrEqual(zone.w);
    // Somebody else's squad cannot be moved: it has only made its first steps.
    expect(Math.hypot((post(foe?.id)?.x ?? 0) - (foe?.x ?? 0), (post(foe?.id)?.y ?? 0) - (foe?.y ?? 0))).toBeLessThan(
      1500,
    );
    expect(begun.state).toMatchObject({ phase: "fight", tick: 1, sides: { attacker: { doctrine: "defensive" } } });
    // A second tap does not move anybody and does not start the clock again.
    const again = await beginFieldBattle(db.pool, id, called.id, { doctrine: "aggressive", places: [] });
    expect(again.state.sides.attacker.doctrine).toBe("defensive");
    expect(again.clock_from).toEqual(begun.clock_from);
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
    const scenario = scenarios.get(tryout.scenario) as FieldScenario;
    const grid = prepareField(scenarioMap(maps.get(scenario.map) as Parameters<typeof scenarioMap>[0], scenario));
    const seen = forecast(battle.state, grid, { rules, troops }, "attacker", ["defender"], 1000);
    const end = await refreshFieldBattle(db.pool, battle.id, battle.clock_from.getTime() + 10 * MINUTE);
    expect(seen?.event).toEqual({ type: "over", winner: end.winner });
    expect(end.state.tick).toBe(battle.state.tick + (seen?.ticks ?? 0));
  });

  describe("over HTTP", () => {
    it("gives the captain's gift for the first battle once", async () => {
      const { id, call } = await player(null);
      const { lesson } = loadFieldContent().campaign;
      expect((await call("POST", "/field/first")).json()).toEqual({ loot: lesson });
      expect((await call("POST", "/field/first")).json()).toEqual({ loot: {} });
      expect((await getBalances(db.pool, id)).gold).toBe(lesson.gold);
    });

    it("begins the bestiary with the beasts of the first battle, met and not yet beaten", async () => {
      const foes = loadFieldContent().first.defender.squads.map((s) => s.troop);
      const [early, late] = [await player(), await player(null)];
      expect((await getArmy(db.pool, early.id)).bestiary).toEqual({});
      for (const { call } of [early, late]) await call("POST", "/field/first");
      // The nation may be chosen before the first battle or after it.
      await chooseNation(db.pool, late.id, "zona");
      for (const { id } of [early, late]) {
        const { bestiary } = await getArmy(db.pool, id);
        expect(Object.keys(bestiary).sort()).toEqual([...foes].sort());
        for (const note of Object.values(bestiary)) {
          expect(note.felled).toBeGreaterThan(0);
          expect(note.won).toBe(0);
        }
      }
    });

    it("hides the future and the enemy's plans", async () => {
      const { call } = await player();
      const started = await call("POST", "/field/battles", own);
      expect(started.statusCode).toBe(201);
      const { battle } = started.json<{ battle: FieldBattleReply }>();
      expect(battle).toMatchObject({ status: "active", tick: 0, nextTickAt: null });
      const begun = await call("POST", `/field/battles/${battle.id}/begin`, { doctrine: "aggressive" });
      expect(begun.json().battle).toMatchObject({ tick: 1 });
      const { battle: seen } = (await call("GET", `/field/battles/${battle.id}`)).json<{ battle: FieldBattleReply }>();
      expect(seen.view).not.toHaveProperty("rng");
      expect(JSON.stringify(seen)).not.toMatch(/"rng"|"seed"/);
      for (const s of seen.view.squads.filter((s) => s.side !== seen.side)) {
        expect(s).toMatchObject({ order: { kind: "none" }, condition: null, way: [] });
      }
      expect(Date.parse(seen.nextTickAt as string) - Date.parse(seen.now)).toBeGreaterThan(0);
      expect(seen).toMatchObject({ status: "active", format: "medium", tickSeconds: 60, result: null });
    });

    it("hurries for a player who cannot wait, and only then", async () => {
      const [{ call }, other] = [await player(), await player()];
      const { battle } = (await call("POST", "/field/battles", tryout)).json<{ battle: FieldBattleReply }>();
      const url = `/field/battles/${battle.id}`;
      // Before the squads have taken their places there is no clock to hurry.
      expect((await call("POST", `${url}/hurry`, { ticks: 3 })).json().battle.tick).toBe(0);
      await call("POST", `${url}/begin`, { doctrine: "aggressive" });
      const { battle: ahead } = (await call("POST", `${url}/hurry`, { ticks: 3 })).json<{ battle: FieldBattleReply }>();
      expect(ahead.tick).toBe(4);
      // The clock goes on from there: the next tick is a whole one away.
      const whole = ahead.tickSeconds * 1000;
      const wait = Date.parse(ahead.nextTickAt as string) - Date.parse(ahead.now);
      expect(wait).toBeGreaterThan(whole * 0.5);
      expect(wait).toBeLessThanOrEqual(whole);
      expect((await call("GET", url)).json().battle.tick).toBe(4);
      expect((await call("POST", `${url}/hurry`, { ticks: 50 })).statusCode).toBe(400);
      expect((await other.call("POST", `${url}/hurry`, { ticks: 1 })).statusCode).toBe(404);
    });

    it("stands still for a player who has to think, but not for ever", async () => {
      const [{ id, call }, other] = [await player(), await player()];
      const { battle } = (await call("POST", "/field/battles", tryout)).json<{ battle: FieldBattleReply }>();
      const url = `/field/battles/${battle.id}`;
      const ask = async (method: "GET" | "POST", path = "", body?: object) =>
        (await call(method, `${url}${path}`, body)).json<{ battle: FieldBattleReply }>().battle;
      expect(await ask("POST", "/pause", { on: true })).toMatchObject({ paused: false, tick: 0 });
      const begun = await ask("POST", "/begin", { doctrine: "aggressive" });
      const still = await ask("POST", "/pause", { on: true });
      expect(still).toMatchObject({ paused: true, nextTickAt: null, tick: begun.tick });

      // Two hours later it is the same minute, and an order is taken.
      const age = (hours: number) =>
        db.pool.query(
          `UPDATE field_battles SET clock_from = clock_from - make_interval(hours => $2),
             paused_at = paused_at - make_interval(hours => $2) WHERE id = $1`,
          [battle.id, hours],
        );
      await age(2);
      expect(await ask("GET")).toMatchObject({ paused: true, tick: begun.tick });
      const squad = still.view.squads.find((s) => s.side === still.side)?.id as string;
      const told = await ask("POST", "/orders", { order: { type: "hold", squads: [squad] } });
      expect(told).toMatchObject({ paused: true, tick: begun.tick, points: still.points - 1 });
      expect((await other.call("POST", `${url}/pause`, { on: false })).statusCode).toBe(404);
      const on = await ask("POST", "/pause", { on: false });
      expect(on).toMatchObject({ paused: false, tick: begun.tick });
      expect(Date.parse(on.nextTickAt as string)).toBeGreaterThan(Date.parse(on.now));

      // Nobody keeps an army on the field for ever.
      await ask("POST", "/pause", { on: true });
      const { pauseHours } = loadFieldContent().campaign;
      expect((await nextLook(db.pool, battle.id))?.at).toBeGreaterThan(Date.now() + (pauseHours - 1) * 3_600_000);
      await age(pauseHours + 1);
      const late = await lookAtFieldBattle(db.pool, id, battle.id);
      expect(late.paused_at).toBeNull();
      expect(late.state.tick).toBeGreaterThan(begun.tick);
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
      expect((await second.call("POST", `${url}/begin`, { doctrine: "aggressive" })).statusCode).toBe(404);
      expect((await first.call("POST", `${url}/begin`, { doctrine: "aggressive" })).statusCode).toBe(200);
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
      expect((await call("POST", `${url}/begin`, { doctrine: "lazy" })).statusCode).toBe(400);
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
      expect(notes[0]).toMatchObject({ kind: "battle", ref: battle, read: false, title: "Через річку" });
      const read = await call("POST", "/notes/read", { last: notes[0].id });
      expect(read.json().notes[0].read).toBe(true);
    });
  });
});
